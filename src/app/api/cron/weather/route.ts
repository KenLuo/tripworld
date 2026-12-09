import { connection } from "next/server";

import { getDb } from "@/db/client";
import { refreshTripWeather, tripsInForecastWindow } from "@/weather/service";

import { cronAuthorized } from "../authorize";

// 每日排程（T20）：更新出發前七天到回程那天的行程天氣。每趟各自的次數上限照算；
// 一趟失敗不影響其他趟。回應只有筆數，不輸出行程內容或錯誤細節。
export async function GET(request: Request) {
  await connection();
  if (!cronAuthorized(request)) return Response.json({ ok: false }, { status: 401 });

  const db = getDb();
  let trips = 0;
  let updated = 0;
  let failed = 0;
  for (const tripId of await tripsInForecastWindow(db)) {
    trips += 1;
    try {
      updated += (await refreshTripWeather(db, tripId)).updated;
    } catch (error) {
      failed += 1;
      console.error("天氣更新失敗", tripId, error instanceof Error ? error.message : "未知錯誤");
    }
  }
  return Response.json({ ok: true, trips, updated, failed });
}
