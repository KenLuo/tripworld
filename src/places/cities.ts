import { and, eq, isNull } from "drizzle-orm";

import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import { TripRuleError } from "@/trip/core";

// 建立行程時輸入的城市。地點服務（T7）完成前，城市一律建為未驗證的地點，
// 以名稱辨識、重複輸入時沿用同一筆；T7 會再以地圖服務驗證。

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
