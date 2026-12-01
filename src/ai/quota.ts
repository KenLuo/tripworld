import { and, eq, gte, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { quotas, usageEvents } from "@/db/schema";

// 每位使用者每日的 AI 呼叫次數上限（quota.user_daily_ai，未設定時用預設值）。
// 「每日」以台灣時間的日曆日計算。

export const DEFAULT_DAILY_AI_LIMIT = 50;

export class AiQuotaError extends Error {
  constructor(public readonly limit: number) {
    super(`今天的 AI 使用次數已達上限（${limit} 次），明天再試。`);
    this.name = "AiQuotaError";
  }
}

/** 台灣時間今天 00:00 的時刻。 */
export function startOfTaipeiDay(now: Date) {
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return new Date(Date.UTC(taipei.getUTCFullYear(), taipei.getUTCMonth(), taipei.getUTCDate()) - 8 * 60 * 60 * 1000);
}

export async function dailyAiLimit(db: Db) {
  const [row] = await db.select({ limit: quotas.limit }).from(quotas).where(eq(quotas.scope, "user_daily_ai"));
  return row?.limit ?? DEFAULT_DAILY_AI_LIMIT;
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
