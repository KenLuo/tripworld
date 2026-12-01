import { and, eq, isNull } from "drizzle-orm";

import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import { TripRuleError } from "@/trip/core";

import { placesProviderFromEnv } from "./provider";
import { resolvePlace } from "./service";

// 建立行程時輸入的城市。沒有設定地圖服務時，城市建為未驗證的地點，
// 以名稱辨識、重複輸入時沿用同一筆。

export async function ensureCityPlace(db: Db, rawName: string) {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) throw new TripRuleError("請輸入城市名稱");
  if (name.length > 80) throw new TripRuleError("城市名稱太長");
  const [existing] = await db
    .select({ id: places.id })
    .from(places)
    .where(and(eq(places.kind, "city"), eq(places.name, name), isNull(places.providerPlaceId)))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(places)
    .values({ kind: "city", name, verification: "unverified" })
    .returning({ id: places.id });
  return created.id;
}

/**
 * 建立行程與城市段時使用：有設定地圖服務就查詢驗證（並取得座標以判斷時區），
 * 沒有就建為未驗證的城市。
 */
export async function resolveCity(
  db: Db,
  rawName: string,
  context: { userId: string; tripId: string | null },
): Promise<{ placeId: string; location?: { lat: number; lng: number } }> {
  const provider = placesProviderFromEnv();
  if (!provider) return { placeId: await ensureCityPlace(db, rawName) };
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) throw new TripRuleError("請輸入城市名稱");
  if (name.length > 80) throw new TripRuleError("城市名稱太長");
  const result = await resolvePlace(db, { provider }, { input: name, name, kind: "city", ...context });
  return { placeId: result.placeId, location: result.location };
}
