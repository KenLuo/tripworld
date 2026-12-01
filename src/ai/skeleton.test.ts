import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, proposals, quotas, tripMembers, usageEvents, users, wishItems } from "@/db/schema";
import { acceptProposal, listProposals } from "@/proposals/engine";
import { SKELETON_OPERATIONS } from "@/proposals/operations";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addBooking, addItem, createTrip, getTripView } from "@/trip/core";

import { AiQuotaError } from "./quota";
import { checkSkeleton, requestSkeletonProposal } from "./skeleton";
import { AiUnavailableError, type SkeletonModel, type SkeletonOutput, type SkeletonRequest } from "./skeleton-model";

const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 2000 };

// 全部以替身模型與固定的回答測試，不呼叫 AI。

function fakeModel(answers: SkeletonOutput[]) {
  const requests: SkeletonRequest[] = [];
  const model: SkeletonModel = {
    async propose(input) {
      requests.push(input);
      const next = answers.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

const seg = (city: string, nights: number, arrival: SkeletonOutput["segments"][number]["arrival"] = null) => ({
  city,
  localName: city,
  englishName: city,
  nights,
  suggestedNightsMin: Math.max(1, nights - 1),
  suggestedNightsMax: nights + 1,
  reason: `${city}值得住 ${nights} 晚`,
  arrival,
});

describe("骨架分配的檢查", () => {
  it("晚數總和、理由、範圍、重複城市", () => {
    expect(checkSkeleton({ summary: "x", segments: [seg("里斯本", 5), seg("波多", 4)] }, 9)).toEqual([]);
    expect(checkSkeleton({ summary: "x", segments: [seg("里斯本", 5), seg("波多", 3)] }, 9)).toEqual([
      "各城市晚數加總是 8，必須剛好是 9",
    ]);
    const bad = { ...seg("波多", 4), reason: " ", suggestedNightsMin: 5, suggestedNightsMax: 3 };
    expect(checkSkeleton({ summary: "x", segments: [seg("波多", 5), bad] }, 9)).toEqual(
      expect.arrayContaining(["同一個城市不可出現兩次，請合併", "波多 缺少理由", "波多 的建議晚數範圍不正確"]),
    );
  });
});

describe.skipIf(!testDatabaseUrl)("AI 骨架提案", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "editor", isAdmin: false };
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "editor", name: "家人", email: "editor@example.com" },
    ]);
    for (const name of ["里斯本", "波多"]) {
      const [row] = await db.insert(places).values({ kind: "city", name }).returning();
      city[name] = row.id;
    }
    await db.insert(wishItems).values({ userId: "owner", rawInput: "想去佩納宮" });
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  const portugal = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙",
      startDate: "2027-02-03",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 5 },
        { cityPlaceId: city["波多"], nights: 4 },
      ],
    });
    await db.insert(tripMembers).values({ tripId, userId: "editor", role: "editor" });
    return tripId;
  };

  it("產出提案：晚數總和等於總天數、每段有理由、只有城市段操作；採用後行程照分配", async () => {
    const tripId = await portugal();
    const fake = fakeModel([
      {
        summary: "里斯本為主、辛特拉住兩晚、波多收尾",
        segments: [
          seg("里斯本", 4),
          seg("辛特拉", 2, { mode: "train", note: "火車約 40 分鐘" }),
          seg("波多", 3, { mode: "train", note: "火車約 3 小時" }),
        ],
      },
    ]);
    const proposalId = await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {
      preferences: "不想每天換飯店",
    });

    // 送給 AI 的內容包含總晚數、目前安排、願望清單與偏好。
    expect(fake.requests[0].request).toContain("總晚數：9");
    expect(fake.requests[0].request).toContain("里斯本 5 晚、波多 4 晚");
    expect(fake.requests[0].request).toContain("想去佩納宮");
    expect(fake.requests[0].request).toContain("不想每天換飯店");

    const [proposal] = await listProposals(db, owner, tripId);
    expect(proposal).toMatchObject({ id: proposalId, scope: "trip", status: "pending" });
    expect(proposal.summary).toContain("里斯本 4 晚、辛特拉 2 晚、波多 3 晚");
    expect(proposal.operations.every((op) => SKELETON_OPERATIONS.has(op.op))).toBe(true);

    await acceptProposal(db, owner, proposalId, proposal.operations.map((_, i) => i));
    const view = await getTripView(db, tripId);
    const names = await db.select().from(places);
    const nameOf = (id: string) => names.find((p) => p.id === id)!.name;
    expect(view.segments.map((s) => [nameOf(s.cityPlaceId), s.nights])).toEqual([
      ["里斯本", 4],
      ["辛特拉", 2],
      ["波多", 3],
    ]);
    expect(view.trip.totalNights).toBe(9);
    expect(view.segments.every((s) => s.suggestionReason)).toBe(true);
    expect(view.segments[1].arrival).toEqual({ legs: [{ mode: "train" }], note: "火車約 40 分鐘" });
    expect(view.segments[0].arrival).toBeNull();
  });

  it("已規劃的每日項目、航班與未排入會當作背景交給 AI；不含敏感欄位", async () => {
    const tripId = await portugal();
    const view = await getTripView(db, tripId);
    await addItem(db, tripId, "owner", {
      kind: "sight",
      title: "貝倫塔",
      time: { type: "slot", slot: "morning" },
      isKey: true,
      source: "user",
      variantId: view.segments[0].days[1].variants[0].id,
    });
    await addItem(db, tripId, "owner", { kind: "meal", title: "百年蛋塔", source: "user" });
    await addBooking(db, tripId, {
      kind: "flight",
      status: "booked",
      source: "user",
      airline: "長榮航空",
      flightNumber: "BR123",
      confirmationCode: "SECRET1",
      departAt: new Date("2027-02-03T00:00:00Z"),
    });
    const fake = fakeModel([{ summary: "維持", segments: [seg("里斯本", 5), seg("波多", 4)] }]);
    await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {});
    const request = fake.requests[0].request;
    expect(request).toContain("2/4");
    expect(request).toContain("上午 貝倫塔【重點】");
    expect(request).toContain("未排入（還沒決定哪天）：\n- 百年蛋塔");
    expect(request).toContain("長榮航空 BR123：2027-02-03 起飛");
    expect(request).not.toContain("SECRET1");
    expect(fake.requests[0].instructions).toContain("已經排了很多每日項目或訂了住宿的城市");
  });

  it("可以重排與移除城市", async () => {
    const tripId = await portugal();
    const fake = fakeModel([{ summary: "北部為主", segments: [seg("波多", 5), seg("科英布拉", 4, { mode: "train", note: "約 1 小時" })] }]);
    const proposalId = await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {});
    const [proposal] = await listProposals(db, owner, tripId);
    await acceptProposal(db, owner, proposalId, proposal.operations.map((_, i) => i));
    const view = await getTripView(db, tripId);
    const names = await db.select().from(places);
    expect(view.segments.map((s) => names.find((p) => p.id === s.cityPlaceId)!.name)).toEqual(["波多", "科英布拉"]);
    expect(view.trip.totalNights).toBe(9);
  });

  it("晚數總和不符時附上問題再問一次；兩次都不符就不建立提案", async () => {
    const tripId = await portugal();
    const retry = fakeModel([
      { summary: "少一晚", segments: [seg("里斯本", 5), seg("波多", 3)] },
      { summary: "修正", segments: [seg("里斯本", 5), seg("波多", 4)] },
    ]);
    await requestSkeletonProposal(db, { model: retry.model, places: null }, owner, tripId, {});
    expect(retry.requests).toHaveLength(2);
    expect(retry.requests[1].request).toContain("各城市晚數加總是 8，必須剛好是 9");

    const other = await portugal();
    const bad = fakeModel([
      { summary: "x", segments: [seg("里斯本", 2)] },
      { summary: "y", segments: [seg("里斯本", 3)] },
    ]);
    await expect(requestSkeletonProposal(db, { model: bad.model, places: null }, owner, other, {})).rejects.toThrow(
      AiUnavailableError,
    );
    expect(await db.select().from(proposals).where(eq(proposals.tripId, other))).toEqual([]);
  });

  it("每位使用者每日次數上限生效：達上限時不呼叫 AI", async () => {
    await db.insert(quotas).values({ scope: "user_daily_ai", limit: 1 });
    const tripId = await portugal();
    const fake = fakeModel([
      { summary: "a", segments: [seg("里斯本", 5), seg("波多", 4)] },
      { summary: "b", segments: [seg("里斯本", 4), seg("波多", 5)] },
    ]);
    await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {});
    await expect(requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {})).rejects.toThrow(
      AiQuotaError,
    );
    expect(fake.requests).toHaveLength(1);
    // 前一天的用量不算今天的。
    await db.update(usageEvents).set({ at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) });
    await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {});
    expect(fake.requests).toHaveLength(2);
  });

  it("換一種分配時，把先前的提案告訴 AI", async () => {
    const tripId = await portugal();
    const fake = fakeModel([
      { summary: "里斯本為主", segments: [seg("里斯本", 6), seg("波多", 3)] },
      { summary: "波多為主", segments: [seg("里斯本", 3), seg("波多", 6)] },
    ]);
    await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, {});
    await requestSkeletonProposal(db, { model: fake.model, places: null }, owner, tripId, { alternative: true });
    expect(fake.requests[1].request).toContain("明顯不同的另一種分配");
    expect(fake.requests[1].request).toContain("里斯本為主");
  });

  it("只有擁有者能請 AI；沒有設定 AI 時說明原因", async () => {
    const tripId = await portugal();
    const fake = fakeModel([]);
    await expect(requestSkeletonProposal(db, { model: fake.model, places: null }, editor, tripId, {})).rejects.toThrow(
      PermissionError,
    );
    await expect(requestSkeletonProposal(db, { model: null, places: null }, owner, tripId, {})).rejects.toThrow("尚未設定 AI");
    expect(fake.requests).toHaveLength(0);
  });
});
