import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { dailyBatchSegments, places, proposals, quotas, usageEvents, users } from "@/db/schema";
import { listProposals, rejectProposal } from "@/proposals/engine";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, createTrip, getTripView } from "@/trip/core";

import type { AiRequest } from "./claude";
import {
  continueDailyBatch,
  DailyBatchError,
  finishDailyBatch,
  getDailyBatchView,
  rerunBatchSegment,
  runNextBatchSegment,
  STALE_RUNNING_MS,
  splitDays,
  startDailyBatch,
} from "./daily-batch";
import type { DailyModel, DailyOutput } from "./daily-model";

// 以替身模型測試，不呼叫 AI。替身依請求裡「請排這 N 天」列出的識別碼，每天排一個新項目。
const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 3000, outputTokens: 4000, cacheWriteTokens: 0, cacheReadTokens: 0 };

function planner(options: { badTimes?: number; keep?: Map<string, string> } = {}) {
  const requests: AiRequest[] = [];
  let bad = options.badTimes ?? 0;
  let n = 0;
  const model: DailyModel = {
    async propose(input) {
      requests.push(input);
      const wanted = input.request.split("請排這")[1].split("\n").flatMap((line) => line.match(/\[([0-9a-f-]{36})\]/)?.[1] ?? []);
      // 故意漏掉最後一天，讓程式檢查不通過。
      const days = bad-- > 0 ? wanted.slice(0, -1) : wanted;
      const output: DailyOutput = {
        summary: "慢慢走",
        days: days.map((variantId) => ({
          variantId,
          title: `第 ${++n} 個安排`,
          summary: "",
          items: [
            // 已排的項目要放回原本那一天。
            ...(options.keep?.has(variantId)
              ? [{ existingItemId: options.keep.get(variantId)!, kind: "sight" as const, title: "已排", description: "", slot: null, place: null, isKey: false, arrival: null }]
              : []),
            { existingItemId: null, kind: "sight", title: `景點${n}`, description: "", slot: "afternoon", place: null, isKey: false, arrival: null },
          ],
        })),
      };
      return { output, usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

describe("長城市段拆批", () => {
  it("每批最多 7 天、平均分配，最後一批排到這一段最後一天", () => {
    expect(splitDays(2)).toEqual([{ dayFrom: 0, dayCount: null }]);
    expect(splitDays(7)).toEqual([{ dayFrom: 0, dayCount: null }]);
    expect(splitDays(8)).toEqual([
      { dayFrom: 0, dayCount: 4 },
      { dayFrom: 4, dayCount: null },
    ]);
    expect(splitDays(12)).toEqual([
      { dayFrom: 0, dayCount: 6 },
      { dayFrom: 6, dayCount: null },
    ]);
    expect(splitDays(15)).toEqual([
      { dayFrom: 0, dayCount: 5 },
      { dayFrom: 5, dayCount: 5 },
      { dayFrom: 10, dayCount: null },
    ]);
  });
});

describe.skipIf(!testDatabaseUrl)("一鍵排整趟每日行程", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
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

  // 每個城市段第一天先排一個項目，讓 AI 的安排不是「第一次」，提案維持待決定。
  const planned = async (tripId: string) => {
    const view = await getTripView(db, tripId);
    const keep = new Map<string, string>();
    for (const segment of view.segments) {
      const variantId = segment.days[0].variants[0].id;
      keep.set(variantId, await addItem(db, tripId, "owner", { kind: "sight", title: "已排", source: "user", variantId }));
    }
    return keep;
  };

  // 里斯本 2 晚（2 天）、波多 1 晚（2 天，含離開當天）。
  const portugal = () =>
    createTrip(db, "owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 2 },
        { cityPlaceId: city["波多"], nights: 1 },
      ],
    });

  it("依城市段順序一段一段排，每段一份 segment 提案；後段參考前段待決定的安排；排完批次結束", async () => {
    const tripId = await portugal();
    const fake = planner({ keep: await planned(tripId) });
    await startDailyBatch(db, owner, tripId, "不要太早出門");

    const first = await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    expect(first).toMatchObject({ state: "ran", remaining: 1, outcome: null });
    expect(fake.requests[0].request).toContain("里斯本第 1 天");
    expect(fake.requests[0].request).not.toContain("前面幾段");
    expect(fake.requests[0].request).toContain("使用者的偏好：不要太早出門");

    const second = await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    expect(second).toMatchObject({ state: "ran", remaining: 0 });
    expect(fake.requests[1].request).toContain("波多第 1 天");
    expect(fake.requests[1].request).toContain("- 里斯本：景點1、景點2");

    expect(await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId)).toEqual({ state: "idle", remaining: 0 });
    const list = await listProposals(db, owner, tripId);
    expect(list.map((p) => [p.scope, p.prompt])).toEqual([
      ["segment", "排波多的 2 天：不要太早出門"],
      ["segment", "排里斯本的 2 天：不要太早出門"],
    ]);
    const view = await getDailyBatchView(db, owner, tripId);
    expect(view).toMatchObject({ active: false, waiting: 0, running: false });
    expect(view!.segments.map((s) => [s.city, s.days, s.status, s.proposalStatus])).toEqual([
      ["里斯本", 2, "done", "pending"],
      ["波多", 2, "done", "pending"],
    ]);
    // 每段計一次
    expect(await db.select().from(usageEvents)).toHaveLength(2);
    // 結束後可以再開始新的一次
    await expect(startDailyBatch(db, owner, tripId)).resolves.toBeTruthy();
  });

  it("原本空白的段落排好直接採用，回報第一個有變動的日子；後段以已採用的內容為背景", async () => {
    const tripId = await portugal();
    const fake = planner();
    await startDailyBatch(db, owner, tripId);
    const first = await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    expect(first).toMatchObject({ state: "ran", outcome: { firstDate: "2027-02-04" } });
    await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    // 前段已採用，不再列為「還沒決定的安排」，而是出現在行程內容裡
    expect(fake.requests[1].request).not.toContain("前面幾段");
    expect(fake.requests[1].request).toContain("景點1");
    const view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => [s.status, s.proposalStatus, s.priorChanged])).toEqual([
      ["done", "accepted", false],
      ["done", "accepted", false],
    ]);
  });

  it("開始前預檢今天的次數；同一趟行程同時只有一次進行中", async () => {
    const tripId = await portugal();
    await db.insert(quotas).values({ scope: "user_daily_ai", limit: 1 });
    await expect(startDailyBatch(db, owner, tripId)).rejects.toThrow("今天只剩 1 次，差 1 次");
    await db.delete(quotas);

    await startDailyBatch(db, owner, tripId);
    await expect(startDailyBatch(db, owner, tripId)).rejects.toThrow(DailyBatchError);
  });

  it("某段失敗就停下並記下原因；按繼續後重排那一段", async () => {
    const tripId = await portugal();
    await startDailyBatch(db, owner, tripId);
    const failing = planner({ badTimes: 2 });
    const result = await runNextBatchSegment(db, { model: failing.model, places: null }, owner, tripId);
    expect(result).toMatchObject({ state: "failed" });
    let view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => s.status)).toEqual(["failed", "pending"]);
    expect(view!.segments[0].error).toContain("仍不符合規則");
    expect(view!.waiting).toBe(2);

    expect(await continueDailyBatch(db, owner, tripId)).toBe(2);
    const ok = planner();
    await runNextBatchSegment(db, { model: ok.model, places: null }, owner, tripId);
    await runNextBatchSegment(db, { model: ok.model, places: null }, owner, tripId);
    view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => s.status)).toEqual(["done", "done"]);
    expect(view!.active).toBe(false);
  });

  it("排行程中斷（逾時）顯示為中斷，詢問後可繼續；結束這次時剩下的段落略過", async () => {
    const tripId = await portugal();
    const batchId = await startDailyBatch(db, owner, tripId);
    const long = new Date(Date.now() - STALE_RUNNING_MS - 60_000);
    const [lisbonRow] = await db.select().from(dailyBatchSegments).where(eq(dailyBatchSegments.batchId, batchId)).orderBy(dailyBatchSegments.position);
    await db
      .update(dailyBatchSegments)
      .set({ status: "running", startedAt: long })
      .where(eq(dailyBatchSegments.segmentId, lisbonRow.segmentId));
    const view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => s.status)).toEqual(["interrupted", "pending"]);
    expect(view!.running).toBe(false);

    expect(await continueDailyBatch(db, owner, tripId)).toBe(2);
    await finishDailyBatch(db, owner, tripId);
    const finished = await getDailyBatchView(db, owner, tripId);
    expect(finished!.active).toBe(false);
    expect(finished!.segments.map((s) => s.status)).toEqual(["skipped", "skipped"]);
  });

  it("前段的提案被拒絕時，後段提示可重新排；重新排會把還沒決定的舊提案標為拒絕", async () => {
    const tripId = await portugal();
    const fake = planner({ keep: await planned(tripId) });
    await startDailyBatch(db, owner, tripId);
    await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    let view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => s.priorChanged)).toEqual([false, false]);

    await rejectProposal(db, owner, view!.segments[0].proposalId!);
    view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => s.priorChanged)).toEqual([false, true]);

    const porto = view!.segments[1];
    await rerunBatchSegment(db, owner, tripId, porto.position);
    const [old] = await db.select().from(proposals).where(eq(proposals.id, porto.proposalId!));
    expect(old.status).toBe("rejected");
    const rerun = await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    expect(rerun).toMatchObject({ state: "ran", segmentId: porto.segmentId });
    // 被拒絕的前段不再當成參考
    expect(fake.requests[2].request).not.toContain("前面幾段");
    view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => [s.status, s.priorChanged])).toEqual([
      ["done", false],
      ["done", false],
    ]);
  });

  it("超過 7 天的城市段拆成幾批，各自一份提案；後一批只排自己的日子並參考前一批", async () => {
    // 里斯本 12 晚（12 天）拆成 6、6；波多 1 晚（2 天）。
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙長住",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 12 },
        { cityPlaceId: city["波多"], nights: 1 },
      ],
    });
    const fake = planner({ keep: await planned(tripId) });
    await db.insert(quotas).values({ scope: "user_daily_ai", limit: 2 });
    await expect(startDailyBatch(db, owner, tripId)).rejects.toThrow("要排 3 段");
    await db.delete(quotas);
    await startDailyBatch(db, owner, tripId);

    let view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => [s.city, s.range, s.days])).toEqual([
      ["里斯本", "第 1–6 天", 6],
      ["里斯本", "第 7–12 天", 6],
      ["波多", null, 2],
    ]);

    for (let i = 0; i < 3; i++) await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    const second = fake.requests[1].request.split("請排這")[1];
    expect(second).toMatch(/^ 6 天/);
    expect(second).toContain("里斯本第 7 天");
    expect(second).not.toContain("里斯本第 6 天");
    // 第一批有已排的項目，提案待決定，列給後面參考；第二批原本空白，已直接採用，改在行程內容裡。
    expect(second).toContain("- 里斯本（第 1 天起）：景點1");
    expect(fake.requests[2].request).toContain("- 里斯本（第 1 天起）：");
    expect(fake.requests[2].request).not.toContain("第 7 天起");

    const list = await listProposals(db, owner, tripId);
    expect(list.map((p) => p.prompt).reverse()).toEqual(["排里斯本的第 1–6 天", "排里斯本的第 7–12 天", "排波多的 2 天"]);
    view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => s.status)).toEqual(["done", "done", "done"]);

    // 重新排第一批：後面兩批提示前面有變動
    await rerunBatchSegment(db, owner, tripId, 0);
    view = await getDailyBatchView(db, owner, tripId);
    expect(view!.segments.map((s) => [s.status, s.priorChanged])).toEqual([
      ["pending", false],
      ["done", true],
      ["done", true],
    ]);
  });

  it("指定城市段時只排那一段（每日畫面排超過 7 天的城市段）", async () => {
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙只排波多",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 2 },
        { cityPlaceId: city["波多"], nights: 10 },
      ],
    });
    const view = await getTripView(db, tripId);
    const porto = view.segments[1].id;
    await expect(startDailyBatch(db, owner, tripId, "", new Date(), "00000000-0000-0000-0000-000000000000")).rejects.toThrow("找不到這個城市段");
    await startDailyBatch(db, owner, tripId, "", new Date(), porto);
    const batch = await getDailyBatchView(db, owner, tripId);
    // 波多 10 晚加離開當天共 11 天，拆成 6、5
    expect(batch!.segments.map((s) => [s.city, s.range])).toEqual([
      ["波多", "第 1–6 天"],
      ["波多", "第 7–11 天"],
    ]);
    const fake = planner();
    await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    const last = await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId);
    expect(last).toMatchObject({ state: "ran", remaining: 0, outcome: { firstDate: "2027-02-12" } });
    expect(await runNextBatchSegment(db, { model: fake.model, places: null }, owner, tripId)).toEqual({ state: "idle", remaining: 0 });
  });

  it("不是擁有者不能使用", async () => {
    const tripId = await portugal();
    await expect(startDailyBatch(db, stranger, tripId)).rejects.toThrow(PermissionError);
    await expect(runNextBatchSegment(db, { model: planner().model, places: null }, stranger, tripId)).rejects.toThrow(PermissionError);
    await expect(getDailyBatchView(db, stranger, tripId)).rejects.toThrow(PermissionError);
  });
});
