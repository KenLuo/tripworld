import { and, eq, gte, sql } from "drizzle-orm";

import { startOfTaipeiDay } from "@/ai/quota";
import { assertAdmin, type Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, photos, tripMembers, trips, usageEvents, users, weatherUsage } from "@/db/schema";
import { todayIn } from "@/trip/today";

import { listQuotas } from "./quotas";

// 用量管理頁（里程碑三 T30）的數字。只有管理者看得到。
// - AI 次數取自 usage_event（每日上限也用它），費用與搜尋次數取自 ai_call。
// - 「今天」「本月」以台灣時間計；天氣的「今天」依各趟行程的時區（與上限的計算相同）。

/** 台灣時間這個月 1 日 00:00 的時刻。 */
export function startOfTaipeiMonth(now: Date) {
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return new Date(Date.UTC(taipei.getUTCFullYear(), taipei.getUTCMonth(), 1) - 8 * 60 * 60 * 1000);
}

const sumInt = (column: Parameters<typeof sql>[1]) => sql<number>`coalesce(sum(${column}), 0)::int`;

export async function getUsageReport(db: Db, actor: Actor, now = new Date()) {
  assertAdmin(actor);
  const dayStart = startOfTaipeiDay(now);
  const monthStart = startOfTaipeiMonth(now);

  const aiToday = await db
    .select({ userId: usageEvents.userId, used: sumInt(usageEvents.units) })
    .from(usageEvents)
    .where(and(eq(usageEvents.kind, "ai"), gte(usageEvents.at, dayStart)))
    .groupBy(usageEvents.userId);
  const aiMonth = await db
    .select({ userId: usageEvents.userId, used: sumInt(usageEvents.units) })
    .from(usageEvents)
    .where(and(eq(usageEvents.kind, "ai"), gte(usageEvents.at, monthStart)))
    .groupBy(usageEvents.userId);
  const costMonth = await db
    .select({ userId: aiCalls.userId, cost: sql<number>`coalesce(sum(${aiCalls.costUsd}), 0)::float8` })
    .from(aiCalls)
    .where(gte(aiCalls.at, monthStart))
    .groupBy(aiCalls.userId);
  const people = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).orderBy(users.email);
  const userRows = people.map((user) => ({
    ...user,
    aiToday: aiToday.find((r) => r.userId === user.id)?.used ?? 0,
    aiMonth: aiMonth.find((r) => r.userId === user.id)?.used ?? 0,
    costMonthUsd: costMonth.find((r) => r.userId === user.id)?.cost ?? 0,
  }));

  const tripRows = await db
    .select({ id: trips.id, title: trips.title, startDate: trips.startDate, timezone: trips.timezone, ownerName: users.name })
    .from(trips)
    .leftJoin(tripMembers, and(eq(tripMembers.tripId, trips.id), eq(tripMembers.role, "owner")))
    .leftJoin(users, eq(users.id, tripMembers.userId))
    .orderBy(trips.startDate);
  const ai = await db
    .select({
      tripId: aiCalls.tripId,
      calls: sql<number>`count(*)::int`,
      cost: sql<number>`coalesce(sum(${aiCalls.costUsd}), 0)::float8`,
      searches: sumInt(aiCalls.webSearches),
    })
    .from(aiCalls)
    .groupBy(aiCalls.tripId);
  const events = await db
    .select({ tripId: usageEvents.tripId, kind: usageEvents.kind, used: sumInt(usageEvents.units) })
    .from(usageEvents)
    .groupBy(usageEvents.tripId, usageEvents.kind);
  const weather = await db.select().from(weatherUsage);
  const photoRows = await db
    .select({ tripId: photos.tripId, count: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${photos.bytes}), 0)::float8` })
    .from(photos)
    .groupBy(photos.tripId);
  const eventOf = (tripId: string, kind: string) => events.find((e) => e.tripId === tripId && e.kind === kind)?.used ?? 0;

  const tripsReport = tripRows.map((trip) => {
    const today = todayIn(trip.timezone, now);
    const a = ai.find((r) => r.tripId === trip.id);
    const p = photoRows.find((r) => r.tripId === trip.id);
    return {
      id: trip.id,
      title: trip.title,
      startDate: trip.startDate,
      ownerName: trip.ownerName,
      aiCalls: a?.calls ?? 0,
      aiCostUsd: a?.cost ?? 0,
      searches: a?.searches ?? 0,
      places: eventOf(trip.id, "places"),
      weatherToday: weather.find((w) => w.tripId === trip.id && w.usedOn === today)?.calls ?? 0,
      images: eventOf(trip.id, "image"),
      photos: p?.count ?? 0,
      photoMb: Math.round(((p?.bytes ?? 0) / 1024 / 1024) * 10) / 10,
    };
  });

  return {
    generatedAt: now.toISOString(),
    totals: {
      costMonthUsd: costMonth.reduce((sum, r) => sum + r.cost, 0),
      aiToday: aiToday.reduce((sum, r) => sum + r.used, 0),
    },
    users: userRows,
    trips: tripsReport,
    quotas: await listQuotas(db),
  };
}

export type UsageReport = Awaited<ReturnType<typeof getUsageReport>>;
