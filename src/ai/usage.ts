import { desc, eq, inArray, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { aiCalls } from "@/db/schema";

import { type AiResult, AiUnavailableError } from "./claude";
import { type AiUsage, costUsd } from "./pricing";
import type { UsageTotals } from "./usage-types";

export type { UsageTotals };

// 每一次 AI 呼叫的 token 用量與預估費用。呼叫失敗但已計費（拒答、截斷、格式錯誤）也照記。

export type AiFeature = (typeof aiCalls.$inferInsert)["feature"];

export type CallContext = {
  userId: string;
  tripId: string | null;
  draftId?: string | null;
  feature: AiFeature;
};

export async function recordAiCall(db: Db, context: CallContext, usage: AiUsage, at = new Date()) {
  const [row] = await db
    .insert(aiCalls)
    .values({
      userId: context.userId,
      tripId: context.tripId,
      draftId: context.draftId ?? null,
      feature: context.feature,
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      cacheReadTokens: usage.cacheReadTokens,
      webSearches: usage.webSearches ?? 0,
      costUsd: costUsd(usage),
      at,
    })
    .returning({ id: aiCalls.id });
  return row.id;
}

/** 呼叫模型並記下用量；回傳結果與這次呼叫的紀錄識別碼（替身模型沒有用量時為 null）。 */
export async function runModel<T>(db: Db, context: CallContext, call: () => Promise<AiResult<T>>) {
  try {
    const result = await call();
    const callId = result.usage ? await recordAiCall(db, context, result.usage) : null;
    return { output: result.output, callId };
  } catch (error) {
    if (error instanceof AiUnavailableError && error.usage) await recordAiCall(db, context, error.usage);
    throw error;
  }
}

/** 把幾次呼叫連到它們產生的提案或草案版本。 */
export async function attachCalls(db: Db, callIds: (string | null)[], refs: { proposalId?: string; draftId?: string; draftVersion?: number }) {
  const ids = callIds.filter((id): id is string => !!id);
  if (ids.length === 0) return;
  await db.update(aiCalls).set(refs).where(inArray(aiCalls.id, ids));
}

const sums = {
  calls: sql<number>`count(*)::int`,
  inputTokens: sql<number>`coalesce(sum(${aiCalls.inputTokens}), 0)::int`,
  outputTokens: sql<number>`coalesce(sum(${aiCalls.outputTokens}), 0)::int`,
  cacheWriteTokens: sql<number>`coalesce(sum(${aiCalls.cacheWriteTokens}), 0)::int`,
  cacheReadTokens: sql<number>`coalesce(sum(${aiCalls.cacheReadTokens}), 0)::int`,
  costUsd: sql<number>`coalesce(sum(${aiCalls.costUsd}), 0)::float8`,
};


/** 每份提案的用量（以提案識別碼為鍵）。 */
export async function usageByProposal(db: Db, proposalIds: string[]) {
  if (proposalIds.length === 0) return new Map<string, UsageTotals>();
  const rows = await db
    .select({ proposalId: aiCalls.proposalId, ...sums })
    .from(aiCalls)
    .where(inArray(aiCalls.proposalId, proposalIds))
    .groupBy(aiCalls.proposalId);
  return new Map(rows.map(({ proposalId, ...totals }) => [proposalId!, totals]));
}

/** 草案每個版本的用量（以版本號為鍵），以及整份草案的合計。 */
export async function usageByDraft(db: Db, draftId: string) {
  const rows = await db
    .select({ version: aiCalls.draftVersion, ...sums })
    .from(aiCalls)
    .where(eq(aiCalls.draftId, draftId))
    .groupBy(aiCalls.draftVersion);
  const total = rows.reduce<UsageTotals>((acc, row) => add(acc, row), empty());
  return { byVersion: new Map(rows.filter((r) => r.version !== null).map(({ version, ...totals }) => [version!, totals])), total };
}

const empty = (): UsageTotals => ({ calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd: 0 });
const add = (a: UsageTotals, b: UsageTotals): UsageTotals => ({
  calls: a.calls + b.calls,
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  costUsd: a.costUsd + b.costUsd,
});

export const FEATURE_LABELS: Record<AiFeature, string> = {
  draft: "建立草案",
  draft_revise: "修改草案",
  skeleton: "建議城市與天數",
  consult: "卡片的問 AI",
  daily: "排每日行程",
  cards: "寫景點卡",
  lodging: "住宿建議",
  interview: "規劃前的提問",
  import: "解析確認信",
  intake: "貼連結分析加入",
  record_assist: "補記的 AI 整理",
};

/** 一趟行程的 AI 用量總表：合計、依功能、最近的呼叫（權限由呼叫端檢查）。 */
export async function tripAiUsage(db: Db, tripId: string) {
  const byFeature = await db
    .select({ feature: aiCalls.feature, ...sums })
    .from(aiCalls)
    .where(eq(aiCalls.tripId, tripId))
    .groupBy(aiCalls.feature);
  const recent = await db
    .select()
    .from(aiCalls)
    .where(eq(aiCalls.tripId, tripId))
    .orderBy(desc(aiCalls.at))
    .limit(50);
  const total = byFeature.reduce<UsageTotals>((acc, row) => add(acc, row), empty());
  return { total, byFeature, recent };
}

export type TripAiUsage = Awaited<ReturnType<typeof tripAiUsage>>;
