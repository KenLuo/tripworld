import { and, gte, inArray, lte, sql } from "drizzle-orm";

import { addDays } from "@/bookings/arrangement";
import type { Db } from "@/db/client";
import { QUOTA_DEFAULTS, quotaLimit } from "@/usage/quotas";
import { places, trips, weatherUsage } from "@/db/schema";
import { englishCityName } from "@/places/timezones";
import { getTripView, setDayWeather } from "@/trip/core";
import { todayIn } from "@/trip/today";

import { openMeteo, type WeatherProvider } from "./provider";
import { FORECAST_DAYS, forecastWindow } from "./window";

export { FORECAST_DAYS, forecastWindow };

// 天氣預報（T20）：只取「今天起七天內」的日子（行程的時區），存進每天的天氣欄位並記下來源與取得時間。
// - 同一天已經取得過的日子不再查（每天一次）；擁有者或編輯者按「更新天氣」可強制重查。
// - 每趟行程每天呼叫天氣服務的次數有上限（地名查詢與預報各算一次）。
// - 權限不在這裡判斷：呼叫端（Server Action、排程）負責。寫入經 src/trip/core.ts。

export const DAILY_CALL_LIMIT = QUOTA_DEFAULTS.trip_daily_weather;

export type WeatherRefresh = {
  updated: number;
  skipped: number;
  /** 沒有更新任何一天的原因（可直接顯示）。 */
  reason?: string;
};

/** 更新一趟行程七天內的天氣。 */
export async function refreshTripWeather(
  db: Db,
  tripId: string,
  options: { force?: boolean; now?: Date; provider?: WeatherProvider } = {},
): Promise<WeatherRefresh> {
  const provider = options.provider ?? openMeteo;
  const now = options.now ?? new Date();
  const view = await getTripView(db, tripId);
  const today = todayIn(view.trip.timezone, now);
  const { from, to } = forecastWindow(today);

  const days = view.segments.flatMap((segment) =>
    segment.days
      .filter((day) => day.date >= from && day.date <= to)
      .map((day) => ({ id: day.id, date: day.date, cityPlaceId: segment.cityPlaceId, weather: day.weather })),
  );
  if (!days.length) return { updated: 0, skipped: 0, reason: "行程裡沒有今天起七天內的日子，出發前七天才會有預報" };

  // 每天一次：今天（行程時區）已經取得過的日子略過。
  const stale = days.filter((day) => options.force || !day.weather || todayIn(view.trip.timezone, new Date(day.weather.fetchedAt)) !== today);
  const skipped = days.length - stale.length;
  if (!stale.length) return { updated: 0, skipped, reason: "今天已經取得過天氣" };

  const cityIds = [...new Set(stale.map((d) => d.cityPlaceId))];
  const cities = await db.select({ id: places.id, name: places.name }).from(places).where(inArray(places.id, cityIds));
  const fetchedAt = now.toISOString();
  let updated = 0;
  let reason: string | undefined;

  for (const cityId of cityIds) {
    const cityDays = stale.filter((d) => d.cityPlaceId === cityId);
    const name = cities.find((c) => c.id === cityId)?.name ?? "";
    const limit = await quotaLimit(db, "trip_daily_weather");
    if (!(await spendCalls(db, tripId, today, 2, limit))) {
      reason = `這趟行程今天查詢天氣的次數已達上限（${limit} 次），明天再試`;
      break;
    }
    const location = await provider.locate(englishCityName(name) ?? name);
    if (!location) {
      reason = `找不到「${name}」的位置，無法取得天氣`;
      continue;
    }
    const dates = cityDays.map((d) => d.date).sort();
    const forecast = await provider.forecast(location, dates[0], dates[dates.length - 1]);
    for (const day of cityDays) {
      const f = forecast.find((x) => x.date === day.date);
      if (!f) continue;
      await setDayWeather(db, tripId, day.id, {
        highC: f.highC,
        lowC: f.lowC,
        rainProbability: f.rainProbability,
        provider: provider.name,
        fetchedAt,
      });
      updated += 1;
    }
  }
  return reason ? { updated, skipped, reason } : { updated, skipped };
}

/** 記一次用量；超過上限就不記並回傳 false。同時進來的請求也不會超過上限。 */
async function spendCalls(db: Db, tripId: string, usedOn: string, calls: number, limit: number) {
  if (calls > limit) return false;
  const rows = await db
    .insert(weatherUsage)
    .values({ tripId, usedOn, calls })
    .onConflictDoUpdate({
      target: [weatherUsage.tripId, weatherUsage.usedOn],
      set: { calls: sql`${weatherUsage.calls} + ${calls}` },
      setWhere: sql`${weatherUsage.calls} + ${calls} <= ${limit}`,
    })
    .returning({ calls: weatherUsage.calls });
  return rows.length > 0;
}

/** 排程用：所有「今天起七天內」有日子的行程（出發前七天到回程那天）。 */
export async function tripsInForecastWindow(db: Db, now = new Date()) {
  // 先用寬鬆的日期範圍篩（各地時區差不超過一天），再依各趟的時區精算。
  const utcToday = now.toISOString().slice(0, 10);
  const rows = await db
    .select({ id: trips.id, startDate: trips.startDate, totalNights: trips.totalNights, timezone: trips.timezone })
    .from(trips)
    .where(
      and(
        lte(trips.startDate, addDays(utcToday, FORECAST_DAYS)),
        gte(sql`${trips.startDate} + ${trips.totalNights}`, addDays(utcToday, -1)),
      ),
    );
  return rows
    .filter((trip) => {
      const today = todayIn(trip.timezone, now);
      const { to } = forecastWindow(today);
      return trip.startDate <= to && addDays(trip.startDate, trip.totalNights) >= today;
    })
    .map((t) => t.id);
}

