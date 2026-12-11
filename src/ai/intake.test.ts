import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, quotas, usageEvents, users } from "@/db/schema";
import type { LatLng, PlacesProvider } from "@/places/provider";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, createTrip, getTripView } from "@/trip/core";

import { analyzePlaceInput, checkIntake, fallbackDraft } from "./intake";
import type { IntakeModel, IntakeOutput } from "./intake-model";
import type { AiRequest } from "./claude";

const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 0 };

// 以替身模型與替身地圖服務測試，不呼叫外部服務。

function fakeModel(answer: (request: AiRequest) => IntakeOutput) {
  const requests: AiRequest[] = [];
  const model: IntakeModel = {
    async fill(input) {
      requests.push(input);
      return { output: answer(input), usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

// 梅田店：連結上的座標附近只找得到這一家。
const UMEDA: LatLng = { lat: 34.7055, lng: 135.4983 };
function fakePlaces() {
  const queries: string[] = [];
  const provider: PlacesProvider = {
    name: "google",
    async searchText(query, options) {
      queries.push(query);
      return options?.radius && options.bias && Math.abs(options.bias.lat - UMEDA.lat) < 0.01 ? ["g-umeda"] : ["g-suburb"];
    },
    async getLocation(id) {
      return id === "g-umeda" ? UMEDA : { lat: 34.6, lng: 135.6 };
    },
  };
  return { provider, queries };
}

const LINK = "https://www.google.com/maps/place/Nankaibuhin+Umeda/@34.7055,135.4983,17z";
const BLOG = "https://example.com/blog/osaka-jazz-night";

const answer = (patch: Partial<IntakeOutput> = {}): IntakeOutput => ({
  title: "南海部品 梅田店",
  kind: "shopping",
  place: "Nankaibuhin Umeda Osaka",
  description: "機車用品連鎖店。",
  variantId: null,
  slot: null,
  start: null,
  end: null,
  reason: "整理好了",
  ...patch,
});

describe("AI 分析結果整理成草稿", () => {
  const days = new Set(["day-1", "day-2"]);

  it("建議的日子在行程中才採用，時段跟著那一天；日子不存在時退回未排入", () => {
    expect(checkIntake(answer({ variantId: "day-2", slot: "afternoon" }), days, "梅田的機車用品店")).toMatchObject({
      variantId: "day-2",
      time: { type: "slot", slot: "afternoon" },
      place: "Nankaibuhin Umeda Osaka",
    });
    expect(checkIntake(answer({ variantId: "nope", slot: "afternoon" }), days, "梅田的機車用品店")).toMatchObject({ variantId: null, time: null });
  });

  it("內容寫明時刻才用鐘點；格式不對或結束早於開始時不採用那個時刻", () => {
    expect(checkIntake(answer({ variantId: "day-1", slot: "night", start: "19:30", end: "21:00" }), days, "x").time).toEqual({
      type: "clock",
      start: "19:30",
      end: "21:00",
    });
    expect(checkIntake(answer({ variantId: "day-1", slot: "night", start: "19:30", end: "18:00" }), days, "x").time).toEqual({ type: "clock", start: "19:30" });
    expect(checkIntake(answer({ variantId: "day-1", slot: "night", start: "晚上七點" }), days, "x").time).toEqual({ type: "slot", slot: "night" });
  });

  it("Google 地圖連結以連結本身為地點；一般網頁的連結留在說明", () => {
    expect(checkIntake(answer(), days, LINK).place).toBe(LINK);
    const draft = checkIntake(answer(), days, BLOG);
    expect(draft.place).toBe("Nankaibuhin Umeda Osaka");
    expect(draft.description).toBe(`機車用品連鎖店。\n來源：${BLOG}`);
  });

  it("沒有 AI 服務時：文字當名稱與地點，網頁連結放進說明，請使用者自己填", () => {
    expect(fallbackDraft("嚴島神社")).toMatchObject({ title: "嚴島神社", place: "嚴島神社", description: "" });
    expect(fallbackDraft(BLOG)).toMatchObject({ title: "", place: "", description: `來源：${BLOG}` });
    expect(fallbackDraft(LINK)).toMatchObject({ title: "Nankaibuhin Umeda", place: LINK });
    expect(fallbackDraft("x").notice).toContain("尚未設定 AI 服務");
  });
});

describe.skipIf(!testDatabaseUrl)("貼上連結或文字由 AI 分析", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  let cityId: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "stranger", name: "路人", email: "stranger@example.com" },
    ]);
    const [row] = await db.insert(places).values({ kind: "city", name: "大阪" }).returning();
    cityId = row.id;
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  const osaka = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "大阪",
      startDate: "2026-12-11",
      timezone: "Asia/Tokyo",
      segments: [{ cityPlaceId: cityId, nights: 3 }],
    });
    const view = await getTripView(db, tripId);
    const day2 = view.segments[0].days[1].variants[0].id;
    await addItem(db, tripId, "owner", { kind: "shopping", title: "梅田百貨", time: { type: "slot", slot: "morning" }, variantId: day2, source: "user" });
    return { tripId, day2 };
  };

  it("Google 地圖連結：座標交給 AI，回傳建議的日子與時段，不寫入行程", async () => {
    const { tripId, day2 } = await osaka();
    const fake = fakeModel(() => answer({ variantId: day2, slot: "afternoon", reason: "和梅田百貨同一區" }));
    const draft = await analyzePlaceInput(db, { model: fake.model, places: fakePlaces().provider }, owner, tripId, LINK);
    expect(draft).toMatchObject({ title: "南海部品 梅田店", place: LINK, variantId: day2, time: { type: "slot", slot: "afternoon" } });
    expect(fake.requests[0].request).toContain("指定位置：34.70550,135.49830");
    expect(fake.requests[0].request).toContain(`[${day2}]`);
    expect(fake.requests[0].request).toContain("Google 地圖連結");

    const view = await getTripView(db, tripId);
    expect(view.unscheduled).toEqual([]);
    expect(view.segments[0].days[1].variants[0].items.map((i) => i.title)).toEqual(["梅田百貨"]);
  });

  it("一般網頁連結：不經地圖服務，交給 AI 讀網頁；內容寫明的時刻成為鐘點", async () => {
    const { tripId, day2 } = await osaka();
    const fake = fakeModel(() => answer({ title: "爵士之夜", kind: "activity", place: "Mister Kelly's Osaka", variantId: day2, slot: "night", start: "19:30" }));
    const geo = fakePlaces();
    const draft = await analyzePlaceInput(db, { model: fake.model, places: geo.provider }, owner, tripId, BLOG);
    expect(geo.queries).toEqual([]);
    expect(fake.requests[0].request).toContain(`網頁連結：\n${BLOG}`);
    expect(draft).toMatchObject({ title: "爵士之夜", place: "Mister Kelly's Osaka", time: { type: "clock", start: "19:30" } });
  });

  it("沒有 AI 服務時回傳讓使用者自己填的草稿；沒有權限的人不能用", async () => {
    const { tripId } = await osaka();
    const draft = await analyzePlaceInput(db, { model: null, places: null }, owner, tripId, "嚴島神社");
    expect(draft).toMatchObject({ title: "嚴島神社", notice: expect.stringContaining("尚未設定 AI 服務") });
    const fake = fakeModel(() => answer());
    await expect(analyzePlaceInput(db, { model: fake.model, places: null }, stranger, tripId, LINK)).rejects.toThrow(PermissionError);
  });
});
