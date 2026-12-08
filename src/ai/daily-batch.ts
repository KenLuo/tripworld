import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { dailyBatches, dailyBatchSegments, places, proposals, tripDays, tripSegments } from "@/db/schema";
import { type AcceptOutcome, autoAcceptIfFirstTime, ProposalError, rejectProposal } from "@/proposals/engine";
import { operationsSchema } from "@/proposals/operations";
import { TripRuleError } from "@/trip/core";

import { AiUnavailableError } from "./claude";
import { type DailyDeps, requestDailyProposal } from "./daily";
import { aiUsedToday, AiQuotaError, dailyAiLimit } from "./quota";

// 一鍵排整趟每日行程（T14 延伸）：依城市段順序，由瀏覽器逐段請 AI 排，每段一份提案。
// - 一次只排一段，沿用 requestDailyProposal（範圍 segment）；行程長達 30 天時，一次排完會太長、太久。
// - 超過 MAX_DAYS_PER_PART 天的城市段拆成幾批平均分配，每批一次 AI、一份提案。
//   實測 12 天以上的一段約 77 項操作、5 分鐘，貼近提案 80 項與函式 300 秒的上限。
// - 下文的「段落」指批次裡的一列：一個城市段，或長城市段的其中一批。
// - 後段的請求附上前段「待決定」提案新增的項目，避免重複；前段被拒絕或部分採用時只提示，不自動重排。
// - 批次只是進度紀錄；行程的修改仍然只經由提案。
// 設計說明見 docs/milestone-1.md「T14 延伸」。

/** 一次 AI 最多排幾天；更長的城市段拆成幾批。 */
export const MAX_DAYS_PER_PART = 7;

/** 把 n 天平均拆成每批不超過 MAX_DAYS_PER_PART 天（例如 12 天拆成 6、6）。最後一批排到這一段最後一天。 */
export function splitDays(days: number): { dayFrom: number; dayCount: number | null }[] {
  const parts = Math.max(1, Math.ceil(days / MAX_DAYS_PER_PART));
  const base = Math.floor(days / parts);
  const extra = days % parts;
  const result: { dayFrom: number; dayCount: number | null }[] = [];
  let from = 0;
  for (let i = 0; i < parts; i++) {
    const count = base + (i < extra ? 1 : 0);
    result.push({ dayFrom: from, dayCount: i === parts - 1 ? null : count });
    from += count;
  }
  return result;
}

/** 依目前的城市段算出要排的段落（城市段順序；長的城市段拆成幾批）。 */
export async function planDailyBatch(db: Db, tripId: string) {
  const segments = await db
    .select({ id: tripSegments.id, days: sql<number>`count(${tripDays.id})::int` })
    .from(tripSegments)
    .leftJoin(tripDays, eq(tripDays.segmentId, tripSegments.id))
    .where(eq(tripSegments.tripId, tripId))
    .groupBy(tripSegments.id, tripSegments.order)
    .orderBy(asc(tripSegments.order));
  const parts = segments.flatMap((segment) => splitDays(segment.days).map((part) => ({ segmentId: segment.id, ...part })));
  return { parts, days: segments.reduce((sum, segment) => sum + segment.days, 0) };
}

/** 段落停在「排行程中」超過這個時間，視為中斷（頁面關掉或函式逾時），可以再認領。 */
export const STALE_RUNNING_MS = 10 * 60 * 1000;

export class DailyBatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DailyBatchError";
  }
}

type User = Extract<Actor, { kind: "user" }>;
type SegmentStatus = (typeof dailyBatchSegments.$inferSelect)["status"];

const isStale = (row: { status: SegmentStatus; startedAt: Date | null }, now: Date) =>
  row.status === "running" && (!row.startedAt || now.getTime() - row.startedAt.getTime() > STALE_RUNNING_MS);

/** 今天的 AI 次數：上限、已用、剩下。 */
export async function aiQuotaLeft(db: Db, userId: string, now = new Date()) {
  const limit = await dailyAiLimit(db);
  const used = await aiUsedToday(db, userId, now);
  return { limit, used, left: Math.max(0, limit - used) };
}

async function assertQuotaFor(db: Db, userId: string, parts: number, now: Date) {
  const { left } = await aiQuotaLeft(db, userId, now);
  if (left < parts) {
    throw new DailyBatchError(`要排 ${parts} 段，至少需要 ${parts} 次 AI；今天只剩 ${left} 次，差 ${parts - left} 次。明天再試，或先排其中幾段。`);
  }
}

async function activeBatch(db: Db, tripId: string) {
  const [row] = await db
    .select()
    .from(dailyBatches)
    .where(and(eq(dailyBatches.tripId, tripId), eq(dailyBatches.status, "active")));
  return row ?? null;
}

async function batchSegments(db: Db, batchId: string) {
  return db.select().from(dailyBatchSegments).where(eq(dailyBatchSegments.batchId, batchId)).orderBy(asc(dailyBatchSegments.position));
}

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "cause" in error
    ? (error as { cause?: { code?: string } }).cause?.code === "23505"
    : (error as { code?: string } | null)?.code === "23505";

/** 開始一鍵排整趟：依目前的城市段順序建立批次。回傳批次識別碼。 */
export async function startDailyBatch(db: Db, actor: Actor, tripId: string, preferences = "", now = new Date()) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const user = actor as User;
  if (await activeBatch(db, tripId)) throw new DailyBatchError("這趟行程還有一次一鍵排行程沒有完成，請先繼續或結束它");
  const { parts } = await planDailyBatch(db, tripId);
  if (parts.length === 0) throw new DailyBatchError("這趟行程還沒有城市段，請先排城市與晚數");
  await assertQuotaFor(db, user.userId, parts.length, now);
  try {
    return await db.transaction(async (tx) => {
      const [batch] = await tx
        .insert(dailyBatches)
        .values({ tripId, requestedBy: user.userId, preferences: preferences.trim().slice(0, 1000), createdAt: now, updatedAt: now })
        .returning({ id: dailyBatches.id });
      await tx.insert(dailyBatchSegments).values(parts.map((part, position) => ({ batchId: batch.id, position, ...part })));
      return batch.id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DailyBatchError("這趟行程還有一次一鍵排行程沒有完成，請先繼續或結束它");
    throw error;
  }
}

/** 繼續：失敗與中斷的段落改回待排，並預檢今天的次數。回傳待排段數。 */
export async function continueDailyBatch(db: Db, actor: Actor, tripId: string, now = new Date()) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const batch = await activeBatch(db, tripId);
  if (!batch) throw new DailyBatchError("沒有進行中的一鍵排行程");
  const rows = await batchSegments(db, batch.id);
  const reopen = rows.filter((r) => r.status === "failed" || isStale(r, now));
  const waiting = rows.filter((r) => r.status === "pending").length + reopen.length;
  if (waiting === 0) throw new DailyBatchError("每一段都已經排好了");
  await assertQuotaFor(db, (actor as User).userId, waiting, now);
  for (const r of reopen) {
    await db
      .update(dailyBatchSegments)
      .set({ status: "pending", error: null, startedAt: null })
      .where(and(eq(dailyBatchSegments.batchId, batch.id), eq(dailyBatchSegments.position, r.position), eq(dailyBatchSegments.status, r.status)));
  }
  await db.update(dailyBatches).set({ updatedAt: now }).where(eq(dailyBatches.id, batch.id));
  return waiting;
}

/** 重新排已排好（或已略過）的一段（以段落順序指定）：還沒決定的舊提案標為拒絕，這一段改回待排。 */
export async function rerunBatchSegment(db: Db, actor: Actor, tripId: string, position: number, now = new Date()) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const batch = await latestBatch(db, tripId);
  if (!batch) throw new DailyBatchError("找不到這次的一鍵排行程");
  const row = (await batchSegments(db, batch.id)).find((r) => r.position === position);
  if (!row) throw new DailyBatchError("這一段不在這次的一鍵排行程裡");
  if (row.status !== "done" && row.status !== "skipped") throw new DailyBatchError("這一段還沒排完，不能重新排");
  if (batch.status !== "active" && (await activeBatch(db, tripId))) throw new DailyBatchError("這趟行程還有一次一鍵排行程沒有完成，請先繼續或結束它");
  await assertQuotaFor(db, (actor as User).userId, 1, now);
  if (row.proposalId) {
    const [proposal] = await db.select({ status: proposals.status }).from(proposals).where(eq(proposals.id, row.proposalId));
    if (proposal?.status === "pending") await rejectProposal(db, actor, row.proposalId);
  }
  await db.transaction(async (tx) => {
    await tx.update(dailyBatches).set({ status: "active", updatedAt: now }).where(eq(dailyBatches.id, batch.id));
    await tx
      .update(dailyBatchSegments)
      .set({ status: "pending", proposalId: null, error: null, startedAt: null, finishedAt: null })
      .where(and(eq(dailyBatchSegments.batchId, batch.id), eq(dailyBatchSegments.position, position)));
  });
}

/** 結束這次：還沒排的段落標為略過。 */
export async function finishDailyBatch(db: Db, actor: Actor, tripId: string, now = new Date()) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const batch = await activeBatch(db, tripId);
  if (!batch) return;
  await db.transaction(async (tx) => {
    await tx
      .update(dailyBatchSegments)
      .set({ status: "skipped", finishedAt: now })
      .where(and(eq(dailyBatchSegments.batchId, batch.id), inArray(dailyBatchSegments.status, ["pending", "running", "failed"])));
    await tx.update(dailyBatches).set({ status: "finished", updatedAt: now }).where(eq(dailyBatches.id, batch.id));
  });
}

/** 沒有待排、排行程中、失敗的段落時，批次結束。 */
async function settle(db: Db, batchId: string, now: Date) {
  const rows = await batchSegments(db, batchId);
  const open = rows.filter((r) => r.status === "pending" || r.status === "failed" || (r.status === "running" && !isStale(r, now)));
  if (open.length === 0) {
    await db.update(dailyBatches).set({ status: "finished", updatedAt: now }).where(eq(dailyBatches.id, batchId));
  }
  return rows.filter((r) => r.status === "pending").length;
}

type BatchRow = typeof dailyBatchSegments.$inferSelect;

/** 段落的日子範圍（城市段內第幾天，0 起算，不含 to）；城市段有幾天由呼叫者提供。 */
const partRange = (row: BatchRow, segmentDays: number) => {
  const to = row.dayCount == null ? segmentDays : Math.min(row.dayFrom + row.dayCount, segmentDays);
  return { from: row.dayFrom, to: Math.max(row.dayFrom, to) };
};

/** 同一個城市段是否拆成好幾批。 */
const isSplit = (rows: BatchRow[], row: BatchRow) => rows.filter((r) => r.segmentId === row.segmentId).length > 1;

/** 前面各段「待決定」提案新增的項目名稱，依城市列出。 */
async function priorSummary(db: Db, rows: BatchRow[], position: number) {
  const earlier = rows.filter((r) => r.position < position && r.proposalId);
  if (earlier.length === 0) return "";
  const found = await db
    .select({ id: proposals.id, status: proposals.status, operations: proposals.operations })
    .from(proposals)
    .where(inArray(proposals.id, earlier.map((r) => r.proposalId!)));
  const cities = await cityNamesOf(db, earlier.map((r) => r.segmentId));
  const lines: string[] = [];
  for (const r of earlier) {
    const proposal = found.find((p) => p.id === r.proposalId);
    if (proposal?.status !== "pending") continue;
    const parsed = operationsSchema.safeParse(proposal.operations);
    if (!parsed.success) continue;
    const titles = parsed.data.flatMap((op) => (op.op === "add_item" && op.item.title ? [op.item.title] : []));
    const part = isSplit(rows, r) ? `（第 ${r.dayFrom + 1} 天起）` : "";
    if (titles.length) lines.push(`- ${cities.get(r.segmentId) ?? "前一個城市"}${part}：${titles.join("、")}`);
  }
  return lines.join("\n");
}

async function cityNamesOf(db: Db, segmentIds: string[]) {
  if (segmentIds.length === 0) return new Map<string, string>();
  const rows = await db
    .select({ segmentId: tripSegments.id, name: places.name })
    .from(tripSegments)
    .innerJoin(places, eq(places.id, tripSegments.cityPlaceId))
    .where(inArray(tripSegments.id, segmentIds));
  return new Map(rows.map((r) => [r.segmentId, r.name]));
}

export type RunResult =
  | { state: "ran"; segmentId: string; position: number; proposalId: string; remaining: number; outcome: AcceptOutcome | null }
  | { state: "failed"; segmentId: string; position: number; error: string }
  | { state: "idle"; remaining: number };

/** 認領並排下一段待排的城市段（一次只排一段）。 */
export async function runNextBatchSegment(db: Db, deps: DailyDeps, actor: Actor, tripId: string, now = new Date()): Promise<RunResult> {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const batch = await activeBatch(db, tripId);
  if (!batch) return { state: "idle", remaining: 0 };

  // 以條件更新認領，避免兩個分頁同時排同一段。
  let claimed: BatchRow | undefined;
  for (let attempt = 0; attempt < 5 && !claimed; attempt++) {
    const [next] = await db
      .select()
      .from(dailyBatchSegments)
      .where(and(eq(dailyBatchSegments.batchId, batch.id), eq(dailyBatchSegments.status, "pending")))
      .orderBy(asc(dailyBatchSegments.position))
      .limit(1);
    if (!next) break;
    [claimed] = await db
      .update(dailyBatchSegments)
      .set({ status: "running", startedAt: now, error: null })
      .where(and(eq(dailyBatchSegments.batchId, batch.id), eq(dailyBatchSegments.position, next.position), eq(dailyBatchSegments.status, "pending")))
      .returning();
  }
  if (!claimed) return { state: "idle", remaining: await settle(db, batch.id, now) };

  const where = and(eq(dailyBatchSegments.batchId, batch.id), eq(dailyBatchSegments.position, claimed.position));
  const ids = { segmentId: claimed.segmentId, position: claimed.position };
  try {
    const priorProposals = await priorSummary(db, await batchSegments(db, batch.id), claimed.position);
    const target = { segmentId: claimed.segmentId, fromDay: claimed.dayFrom, dayCount: claimed.dayCount };
    const proposalId = await requestDailyProposal(db, deps, actor, tripId, target, batch.preferences, { priorProposals });
    await db.update(dailyBatchSegments).set({ status: "done", proposalId, finishedAt: new Date() }).where(where);
    await db.update(dailyBatches).set({ updatedAt: new Date() }).where(eq(dailyBatches.id, batch.id));
    // 這一段原本是空白的（第一次排），直接採用；否則留給使用者勾選。
    const outcome = await autoAcceptIfFirstTime(db, actor, proposalId);
    return { state: "ran", ...ids, proposalId, remaining: await settle(db, batch.id, now), outcome };
  } catch (error) {
    const known =
      error instanceof AiUnavailableError || error instanceof AiQuotaError || error instanceof ProposalError || error instanceof TripRuleError;
    const message = known ? (error as Error).message : "排這一段時發生錯誤，請重試這段";
    await db.update(dailyBatchSegments).set({ status: "failed", error: message, finishedAt: new Date() }).where(where);
    if (!known) throw error;
    return { state: "failed", ...ids, error: message };
  }
}

async function latestBatch(db: Db, tripId: string) {
  const [row] = await db
    .select()
    .from(dailyBatches)
    .where(eq(dailyBatches.tripId, tripId))
    .orderBy(desc(sql`${dailyBatches.status} = 'active'`), desc(dailyBatches.createdAt))
    .limit(1);
  return row ?? null;
}

export type BatchSegmentView = {
  segmentId: string;
  position: number;
  city: string;
  days: number;
  /** 長城市段拆成幾批時，這一批是第幾天到第幾天（例如「第 1–6 天」）；沒有拆就是 null。 */
  range: string | null;
  status: SegmentStatus | "interrupted";
  proposalId: string | null;
  proposalStatus: (typeof proposals.$inferSelect)["status"] | null;
  error: string | null;
  /** 這一段排好之後，前面某段的提案被拒絕或只採用一部分。 */
  priorChanged: boolean;
};

export type DailyBatchView = {
  id: string;
  active: boolean;
  preferences: string;
  segments: BatchSegmentView[];
  /** 還沒排好的段落（待排、失敗、中斷）。 */
  waiting: number;
  /** 正在排的段落（未逾時）。 */
  running: boolean;
};

/** 這趟行程最近一次的一鍵排行程（進行中的優先），畫面用。 */
export async function getDailyBatchView(db: Db, actor: Actor, tripId: string, now = new Date()): Promise<DailyBatchView | null> {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const batch = await latestBatch(db, tripId);
  if (!batch) return null;
  const rows = await batchSegments(db, batch.id);
  const cities = await cityNamesOf(db, rows.map((r) => r.segmentId));
  const dayCounts = rows.length
    ? await db
        .select({ segmentId: tripDays.segmentId, n: sql<number>`count(*)::int` })
        .from(tripDays)
        .where(inArray(tripDays.segmentId, rows.map((r) => r.segmentId)))
        .groupBy(tripDays.segmentId)
    : [];
  const proposalIds = rows.flatMap((r) => (r.proposalId ? [r.proposalId] : []));
  const decided = proposalIds.length
    ? await db
        .select({ id: proposals.id, status: proposals.status, decidedAt: proposals.decidedAt })
        .from(proposals)
        .where(inArray(proposals.id, proposalIds))
    : [];
  const proposalOf = (id: string | null) => (id ? decided.find((p) => p.id === id) : undefined);

  const segments = rows.map((r): BatchSegmentView => {
    const startedAt = r.startedAt;
    // 這一段排好之後，前面某段被重新排（或正在重新排），或它的提案被拒絕、只採用一部分。
    const priorChanged =
      r.status === "done" &&
      !!startedAt &&
      rows.some((e) => {
        if (e.position >= r.position) return false;
        if (e.status === "pending" || e.status === "running" || e.status === "failed") return true;
        if (e.startedAt && e.startedAt > startedAt) return true;
        const p = proposalOf(e.proposalId);
        return !!p && (p.status === "rejected" || p.status === "partially_accepted") && !!p.decidedAt && p.decidedAt > startedAt;
      });
    const { from, to } = partRange(r, dayCounts.find((d) => d.segmentId === r.segmentId)?.n ?? 0);
    return {
      segmentId: r.segmentId,
      position: r.position,
      city: cities.get(r.segmentId) ?? "城市",
      days: to - from,
      range: isSplit(rows, r) ? `第 ${from + 1}–${to} 天` : null,
      status: isStale(r, now) ? "interrupted" : r.status,
      proposalId: r.proposalId,
      proposalStatus: proposalOf(r.proposalId)?.status ?? null,
      error: r.error,
      priorChanged,
    };
  });
  return {
    id: batch.id,
    active: batch.status === "active",
    preferences: batch.preferences,
    segments,
    waiting: segments.filter((s) => s.status === "pending" || s.status === "failed" || s.status === "interrupted").length,
    running: segments.some((s) => s.status === "running"),
  };
}
