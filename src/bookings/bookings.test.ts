import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AiQuotaError } from "@/ai/quota";
import { createDraftShell, getDraft } from "@/ai/draft";
import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, bookings, places, quotas, usageEvents, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addEditor, createTrip, getTripView } from "@/trip/core";

import {
  addTripArrangement,
  confirmTripArrangement,
  listTripArrangements,
  removeTripArrangement,
  updateTripArrangement,
} from "./bookings";
import { importConfirmation } from "./import";
import { type ParseModel, type ParseOutput, toArrangements } from "./parse";

const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 200, cacheWriteTokens: 0, cacheReadTokens: 0 };

const empty = { startTime: null, endDate: null, endTime: null, from: null, to: null, city: null, address: null, carrier: null, number: null, confirmationCode: null, costAmount: null, costCurrency: null, note: null };

function fakeParser(outputs: ParseOutput[]) {
  const calls: unknown[] = [];
  const model: ParseModel = {
    async extract(input) {
      calls.push(input.content);
      const next = outputs.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
  };
  return { model, calls };
}

describe("解析結果的整理", () => {
  it("缺日期的略過；金額去掉符號；只有金額沒有幣別時兩者都不留", () => {
    const result = toArrangements({
      message: "",
      arrangements: [
        { ...empty, kind: "ticket", title: "佩納宮", startDate: "2027-02-06", startTime: "10:00", costAmount: "€ 40.00", costCurrency: "eur" },
        { ...empty, kind: "ticket", title: "沒有日期", startDate: "" },
        { ...empty, kind: "transport", title: "CP 火車", startDate: "2027-02-09", costAmount: "35" },
      ],
    });
    expect(result.skipped).toBe(1);
    expect(result.arrangements).toEqual([
      { kind: "ticket", title: "佩納宮", startDate: "2027-02-06", startTime: "10:00", costAmount: "40.00", costCurrency: "EUR" },
      { kind: "transport", title: "CP 火車", startDate: "2027-02-09" },
    ]);
  });
});

describe.skipIf(!testDatabaseUrl)("行程的已確定安排與匯入確認信", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "editor", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "editor", name: "家人", email: "editor@example.com" },
      { id: "stranger", name: "陌生人", email: "stranger@example.com" },
    ]);
    for (const name of ["里斯本", "波多"]) {
      const [row] = await db.insert(places).values({ kind: "city", name }).returning();
      city[name] = row.id;
    }
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  // 2/4 抵達里斯本住 3 晚，2/7 到波多住 2 晚，2/9 離開。
  const portugal = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 3 },
        { cityPlaceId: city["波多"], nights: 2 },
      ],
      travel: { originAirport: "TPE", arriveOffsetDays: 1, homeOffsetDays: 1 },
    });
    await addEditor(db, tripId, "editor@example.com");
    return tripId;
  };

  const dayItems = async (tripId: string) => {
    const view = await getTripView(db, tripId);
    return view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items.map((i) => [d.date, i.kind, i.title, i.time?.type === "clock" ? i.time.start : null]))));
  };

  it("自己填的安排直接核對過，在對應的日子產生項目；修改會重建項目；刪除會一起移除", async () => {
    const tripId = await portugal();
    const train = { kind: "transport", title: "CP 火車 里斯本 → 波多", startDate: "2027-02-07", startTime: "09:39", endTime: "12:30", from: "Santa Apolónia", to: "Campanhã" };
    const id = await addTripArrangement(db, { places: null }, editor, tripId, train);
    await addTripArrangement(db, { places: null }, owner, tripId, { kind: "lodging", title: "Porto Inn", city: "波多", startDate: "2027-02-07", endDate: "2027-02-09", endTime: "11:00", confirmationCode: "R99" });
    expect(await dayItems(tripId)).toEqual([
      ["2027-02-07", "transit", "CP 火車 里斯本 → 波多", "09:39"],
      ["2027-02-07", "lodging", "入住 Porto Inn", null],
      ["2027-02-09", "lodging", "退房 Porto Inn", "11:00"],
    ]);
    const lodging = (await db.select().from(bookings).where(eq(bookings.kind, "lodging")))[0];
    expect(lodging.segmentId).toBe((await getTripView(db, tripId)).segments[1].id);

    await updateTripArrangement(db, { places: null }, owner, tripId, id, { ...train, startTime: "13:09" });
    expect((await dayItems(tripId)).filter(([, kind]) => kind === "transit")).toEqual([["2027-02-07", "transit", "CP 火車 里斯本 → 波多", "13:09"]]);
    await expect(updateTripArrangement(db, { places: null }, owner, tripId, id, { ...train, kind: "ticket" })).rejects.toThrow("不能改變安排的種類");

    await removeTripArrangement(db, owner, tripId, id);
    expect((await dayItems(tripId)).map(([, kind]) => kind)).toEqual(["lodging", "lodging"]);

    await expect(addTripArrangement(db, { places: null }, stranger, tripId, train)).rejects.toThrow(PermissionError);
    const guest: Actor = { kind: "guest", tripId, revealFields: [] };
    const seen = await listTripArrangements(db, guest, tripId);
    expect(seen.list.map((a) => [a.title, a.confirmationCode])).toEqual([["Porto Inn", undefined]]);
    expect((await listTripArrangements(db, editor, tripId)).list[0].confirmationCode).toBe("R99");
  });

  it("日期對不上的安排會列出衝突", async () => {
    const tripId = await portugal();
    await addTripArrangement(db, { places: null }, owner, tripId, { kind: "lodging", title: "Hotel A", startDate: "2027-02-06", endDate: "2027-02-08" });
    await addTripArrangement(db, { places: null }, owner, tripId, { kind: "ticket", title: "法朵表演", startDate: "2027-03-01" });
    const { conflicts } = await listTripArrangements(db, owner, tripId);
    expect(conflicts).toEqual([
      "住宿「Hotel A」2/6 入住、2/8 退房，沒有落在同一個城市段的日期內",
      "「法朵表演」（3/1）不在旅程期間 2/3–2/10 內",
    ]);
  });

  it("匯入確認信：每份計一次 AI 次數，解析出的安排待核對、不產生項目；核對後才產生", async () => {
    const tripId = await portugal();
    const { model, calls } = fakeParser([
      {
        message: "整理出兩段航班",
        arrangements: [
          { ...empty, kind: "flight", title: "TK 1755 伊斯坦堡 → 里斯本", startDate: "2027-02-04", startTime: "08:05", endDate: "2027-02-04", endTime: "10:50", from: "伊斯坦堡 IST", to: "里斯本 LIS", confirmationCode: "XYZ789" },
          { ...empty, kind: "flight", title: "TK 1760 里斯本 → 伊斯坦堡", startDate: "2027-02-09", startTime: "11:05" },
        ],
      },
    ]);
    const result = await importConfirmation(db, { model, places: null }, owner, { kind: "trip", id: tripId }, { type: "pdf", data: "JVBERi0=" });
    expect(result).toEqual({ added: ["TK 1755 伊斯坦堡 → 里斯本", "TK 1760 里斯本 → 伊斯坦堡"], skipped: 0, message: "整理出兩段航班" });
    expect(JSON.stringify(calls[0])).toContain("application/pdf");
    expect(await db.select().from(usageEvents)).toHaveLength(1);
    expect((await db.select().from(aiCalls).where(eq(aiCalls.tripId, tripId))).map((c) => c.feature)).toEqual(["import"]);

    const listed = await listTripArrangements(db, owner, tripId);
    expect(listed.pending).toBe(2);
    expect(await dayItems(tripId)).toEqual([]);

    await confirmTripArrangement(db, owner, tripId, listed.list[0].id);
    expect(await dayItems(tripId)).toEqual([["2027-02-04", "flight", "TK 1755 伊斯坦堡 → 里斯本", "08:05"]]);
    expect((await listTripArrangements(db, owner, tripId)).pending).toBe(1);

    // 同行編輯者不能使用 AI（匯入要呼叫 AI）；額度用完時不呼叫。
    await expect(importConfirmation(db, { model, places: null }, editor, { kind: "trip", id: tripId }, { type: "text", text: "x" })).rejects.toThrow(PermissionError);
    await db.insert(quotas).values({ scope: "user_daily_ai", limit: 1 });
    await expect(importConfirmation(db, { model, places: null }, owner, { kind: "trip", id: tripId }, { type: "text", text: "x" })).rejects.toThrow(AiQuotaError);
  });

  it("匯入到草案：只有草案的建立者可以；太大的檔案在呼叫 AI 前擋下", async () => {
    const draftId = await createDraftShell(db, owner, { destination: "葡萄牙", dates: { mode: "fixed", departDate: "2027-02-03", homeDate: "2027-02-10" } });
    const { model } = fakeParser([{ message: "", arrangements: [{ ...empty, kind: "lodging", title: "Hotel Avenida", startDate: "2027-02-04", endDate: "2027-02-07", city: "里斯本" }] }]);
    await expect(importConfirmation(db, { model, places: null }, stranger, { kind: "draft", id: draftId }, { type: "text", text: "x" })).rejects.toThrow(PermissionError);
    await expect(importConfirmation(db, { model, places: null }, owner, { kind: "draft", id: draftId }, { type: "pdf", data: "A".repeat(6 * 1024 * 1024) })).rejects.toThrow("檔案太大");
    expect(await db.select().from(usageEvents)).toHaveLength(0);
    await importConfirmation(db, { model, places: null }, owner, { kind: "draft", id: draftId }, { type: "text", text: "Hotel Avenida 確認信" });
    const draft = await getDraft(db, owner, draftId);
    expect(draft.arrangements.map((a) => [a.title, a.source, a.reviewed])).toEqual([["Hotel Avenida", "parsed", false]]);
  });
});
