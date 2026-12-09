import { and, desc, eq, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { aiCalls, photos, trips, usageEvents, weatherUsage } from "@/db/schema";
import { activeProviderId } from "@/illustrations/provider";
import { earliestGeoRefresh, placesNeedingGeo } from "@/places/service";
import { storageConfigFromEnv } from "@/storage/s3";

import { tripPlaceIds } from "./backup";
import { tripTravelDates } from "./travel";

// 出發前檢查（里程碑三 T31）：擁有者在出發前一週內打開，逐項確認。
// 這裡只讀設定與這趟行程的使用紀錄，不呼叫外部服務（不花錢、不佔上限）；
// 實際能不能用，靠清單上的「試一次」由擁有者在正式環境操作確認。

export type ServiceCheck = {
  key: "claude" | "places" | "weather" | "storage" | "illustrations" | "cron";
  label: string;
  configured: boolean;
  /** 未設定時的說明，或設定了但這趟行程還沒用過時的提醒。 */
  note: string;
  /** 這趟行程最近一次成功使用的時間。 */
  lastUsed: Date | null;
  /** 怎麼在正式環境試一次。 */
  howToTry: string;
};

/** 回到家那一天的台灣時間結束（座標要撐到這時候）。 */
export function tripEndsAt(homeDate: string) {
  return new Date(`${homeDate}T23:59:59+08:00`);
}

export async function getPreflight(db: Db, tripId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env) {
  const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
  if (!trip) return null;
  const dates = tripTravelDates(trip);
  const until = tripEndsAt(dates.homeDate);
  const earliest = earliestGeoRefresh(until);
  const geo = await placesNeedingGeo(db, await tripPlaceIds(db, tripId), until);

  const lastUsage = async (kind: (typeof usageEvents.$inferSelect)["kind"]) => {
    const [row] = await db
      .select({ at: usageEvents.at })
      .from(usageEvents)
      .where(and(eq(usageEvents.tripId, tripId), eq(usageEvents.kind, kind)))
      .orderBy(desc(usageEvents.at))
      .limit(1);
    return row?.at ?? null;
  };
  const [lastAi] = await db.select({ at: aiCalls.at }).from(aiCalls).where(eq(aiCalls.tripId, tripId)).orderBy(desc(aiCalls.at)).limit(1);
  const [lastWeather] = await db
    .select({ day: sql<string | null>`max(${weatherUsage.usedOn})` })
    .from(weatherUsage)
    .where(eq(weatherUsage.tripId, tripId));
  const [lastPhoto] = await db.select({ at: photos.createdAt }).from(photos).where(eq(photos.tripId, tripId)).orderBy(desc(photos.createdAt)).limit(1);

  const has = (name: string) => !!env[name]?.trim();
  const storage = !!storageConfigFromEnv(env);
  const imageProvider = activeProviderId(env);
  const services: ServiceCheck[] = [
    {
      key: "claude",
      label: "AI（Claude）",
      configured: has("ANTHROPIC_API_KEY"),
      note: has("ANTHROPIC_API_KEY") ? "" : "缺 ANTHROPIC_API_KEY：AI 提案、寫卡、匯入確認信都不能用",
      lastUsed: lastAi?.at ?? null,
      howToTry: "在任一天按「請 AI 提案」，看得到提案即可",
    },
    {
      key: "places",
      label: "地點查詢（Google Places）",
      configured: has("GOOGLE_MAPS_API_KEY"),
      note: has("GOOGLE_MAPS_API_KEY") ? "" : "缺 GOOGLE_MAPS_API_KEY：新地點會建為未驗證，下面的座標也無法更新",
      lastUsed: await lastUsage("places"),
      howToTry: "按下面的「更新座標」，或在未排入貼一個地圖連結",
    },
    {
      key: "weather",
      label: "天氣預報（Open-Meteo）",
      configured: true,
      note: "不需要金鑰；出發前 7 天內才有預報",
      lastUsed: lastWeather?.day ? new Date(`${lastWeather.day}T12:00:00+08:00`) : null,
      howToTry: "出發前 7 天內，在每日畫面按「更新天氣」",
    },
    {
      key: "storage",
      label: "照片儲存（R2）",
      configured: storage,
      note: storage ? "" : "缺 R2_* 設定：旅途照片與示意圖都不能上傳",
      lastUsed: lastPhoto?.at ?? null,
      howToTry: "在閱覽頁任一項目傳一張照片，再刪掉",
    },
    {
      key: "illustrations",
      label: "景點示意圖",
      configured: storage && !!imageProvider,
      note: !storage ? "缺 R2_* 設定" : imageProvider ? `使用 ${imageProvider}` : "缺圖像服務的金鑰或 ILLUSTRATION_PROVIDER",
      lastUsed: await lastUsage("image"),
      howToTry: "在「景點與住宿」為一張卡畫示意圖（可略過：不影響旅途使用）",
    },
    {
      key: "cron",
      label: "每日排程（清除逾期座標、更新天氣）",
      configured: has("CRON_SECRET"),
      note: has("CRON_SECRET") ? "到 Vercel 的 Cron Jobs 頁面看最近一次執行結果" : "缺 CRON_SECRET：排程會被拒絕",
      lastUsed: null,
      howToTry: "Vercel 專案的 Settings → Cron Jobs，兩個排程都顯示成功",
    },
  ];

  return {
    trip: { id: trip.id, title: trip.title },
    dates,
    geo: {
      verified: geo.verified,
      unverified: geo.unverified,
      stale: geo.stale.length,
      until,
      earliest,
      /** 現在更新的話，座標撐不到回家那天（太早了）。 */
      tooEarly: now < earliest,
    },
    services,
  };
}

export type Preflight = NonNullable<Awaited<ReturnType<typeof getPreflight>>>;
