"use server";

import { getDb } from "@/db/client";
import { placesProviderFromEnv } from "@/places/provider";
import { refreshTripGeo } from "@/places/service";
import { tripPlaceIds } from "@/trip/backup";
import { TripRuleError } from "@/trip/core";
import { getPreflight } from "@/trip/preflight";

import { type ActionResult, authorize, run } from "../../action-utils";

// 出發前檢查（里程碑三 T31）。權限：trip.export（只有擁有者）。

/** 重新取得座標撐不到回家那天的地點；每個地點算一次地點查詢。 */
export async function refreshGeoAction(tripId: string): Promise<ActionResult> {
  return run(async () => {
    const actor = await authorize(tripId, "trip.export");
    const db = getDb();
    const provider = placesProviderFromEnv();
    if (!provider) throw new TripRuleError("尚未設定地圖服務（GOOGLE_MAPS_API_KEY），無法更新座標");
    const preflight = await getPreflight(db, tripId);
    if (!preflight) throw new TripRuleError("找不到這趟行程");
    const result = await refreshTripGeo(db, { provider }, {
      tripId,
      userId: actor.userId,
      placeIds: await tripPlaceIds(db, tripId),
      until: preflight.geo.until,
    });
    const parts = [`更新了 ${result.refreshed} 個地點的座標`];
    if (result.failed) parts.push(`${result.failed} 個地圖服務查不到`);
    if (result.skipped) parts.push(`${result.skipped} 個不是目前地圖服務的地點，略過`);
    if (result.quotaLimit !== null) parts.push(`已達這趟行程的地點查詢上限（${result.quotaLimit} 次），其餘未更新，可請管理者調高後再按一次`);
    return parts.join("；");
  });
}
