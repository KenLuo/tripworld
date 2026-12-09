"use server";

import { getDb } from "@/db/client";
import { refreshTripWeather } from "@/weather/service";

import { authorize, run } from "../../action-utils";

// 「更新天氣」（T20）：成員可以強制重查今天起七天內的天氣；次數照算，達上限時說明原因。
export async function refreshWeatherAction(tripId: string) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    const result = await refreshTripWeather(getDb(), tripId, { force: true });
    if (result.updated === 0) return result.reason ?? "沒有可以更新的天氣";
    return result.reason ? `已更新 ${result.updated} 天的天氣；${result.reason}` : `已更新 ${result.updated} 天的天氣`;
  });
}
