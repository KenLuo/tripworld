import { and, eq, gte, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { aiCalls, usageEvents } from "@/db/schema";
import { QUOTA_DEFAULTS, quotaLimit } from "@/usage/quotas";

// 每位使用者每日的 AI 呼叫次數上限（quota.user_daily_ai，未設定時用預設值）。
// 「每日」以台灣時間的日曆日計算。

export const DEFAULT_DAILY_AI_LIMIT = QUOTA_DEFAULTS.user_daily_ai;

export class AiQuotaError extends Error {
  constructor(
    public readonly limit: number,
    message = `今天的 AI 使用次數已達上限（${limit} 次），明天再試。`,
  ) {
    super(message);
    this.name = "AiQuotaError";
  }
}

/** 每趟行程的網路搜尋次數達上限（T30）。沿用 AiQuotaError，畫面與路由的處理都一樣。 */
export class SearchQuotaError extends AiQuotaError {
  constructor(limit: number) {
    super(limit, `這趟行程的網路搜尋次數已達上限（${limit} 次），請管理者在用量管理頁調整。`);
    this.name = "SearchQuotaError";
  }
}

/** 台灣時間今天 00:00 的時刻。 */
export function startOfTaipeiDay(now: Date) {
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return new Date(Date.UTC(taipei.getUTCFullYear(), taipei.getUTCMonth(), taipei.getUTCDate()) - 8 * 60 * 60 * 1000);
}

export async function dailyAiLimit(db: Db) {
  return quotaLimit(db, "user_daily_ai");
}

/** 這趟行程用掉的網路搜尋次數（ai_call 記下的實際次數）。 */
export async function tripSearchesUsed(db: Db, tripId: string) {
  const [row] = await db
    .select({ used: sql<number>`coalesce(sum(${aiCalls.webSearches}), 0)::int` })
    .from(aiCalls)
    .where(eq(aiCalls.tripId, tripId));
  return row.used;
}

/**
 * 會用網路搜尋的 AI 呼叫前檢查（景點卡、住宿建議、貼地圖連結）。搜尋次數由 AI 決定、事後才知道，
 * 所以只在已達上限時擋下，最後一次可能略為超過。
 */
export async function assertSearchQuota(db: Db, tripId: string) {
  const limit = await quotaLimit(db, "trip_search");
  if ((await tripSearchesUsed(db, tripId)) >= limit) throw new SearchQuotaError(limit);
}

export async function aiUsedToday(db: Db, userId: string, now = new Date()) {
  const [row] = await db
    .select({ used: sql<number>`coalesce(sum(${usageEvents.units}), 0)::int` })
    .from(usageEvents)
    .where(and(eq(usageEvents.userId, userId), eq(usageEvents.kind, "ai"), gte(usageEvents.at, startOfTaipeiDay(now))));
  return row.used;
}

/** 呼叫 AI 前檢查並記一次用量；達上限時丟出 AiQuotaError，不呼叫。 */
export async function chargeAi(db: Db, userId: string, tripId: string | null, now = new Date()) {
  const limit = await dailyAiLimit(db);
  if ((await aiUsedToday(db, userId, now)) >= limit) throw new AiQuotaError(limit);
  await db.insert(usageEvents).values({ userId, tripId, kind: "ai", units: 1, at: now });
}
