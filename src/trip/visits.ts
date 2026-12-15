import { and, eq, inArray, ne } from "drizzle-orm";

import type { Db } from "@/db/client";
import { dayVariants, itemRecords, items, places, tripDays, tripMembers, trips, tripSegments } from "@/db/schema";

import { decidingRecord, type RecordStatus } from "./record-status";

export { visitLabel } from "./visit-label";

// 造訪紀錄（#122）：不另外存，一律由旅途記錄推算。
// - 一個項目「去了」：最後一筆有狀態的記錄是照計畫、有變動或計畫外（跳過不算）。
// - 地點：擇一項目以那筆記錄選的地點為準，否則用項目的地點。只算景點、餐廳、購物、活動。
// - 次數以「不同的行程」計：同一趟去兩次仍是一次。
// - 算誰的：使用者參加的行程中，任何成員記了「去了」，就算這趟的所有成員都去過
//   （家人同行通常只有一個人負責打卡）。只看本人參加過的行程，別人的行程不會流進來。
// - 未驗證的地點本來就依「類型＋名稱」共用同一筆（src/places/service.ts），所以以地點識別碼比對即可。

const VISITED: ReadonlySet<RecordStatus> = new Set(["as_planned", "changed", "unplanned"]);
const COUNTED_KINDS = ["sight", "meal", "shopping", "activity"] as const;

export type Visit = {
  placeId: string;
  placeName: string;
  cityPlaceId: string;
  cityName: string;
  tripId: string;
  tripTitle: string;
  /** 行程抵達第一個城市的日期。 */
  startDate: string;
};

type VisitRow = {
  itemId: string;
  tripId: string;
  tripTitle: string;
  startDate: string;
  cityPlaceId: string;
  itemPlaceId: string | null;
  chosenPlaceId: string | null;
  status: RecordStatus | null;
  recordedAt: Date;
};

/** 由旅途記錄挑出「去了」的項目與實際的地點；同一趟同一地點只留一筆。不碰資料庫。 */
export function visitsFromRecords(rows: readonly VisitRow[]) {
  const byItem = new Map<string, VisitRow[]>();
  for (const row of rows) byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
  const seen = new Set<string>();
  const result: Omit<Visit, "placeName" | "cityName">[] = [];
  for (const list of byItem.values()) {
    const deciding = decidingRecord(list.map((r) => ({ ...r, recordedAt: r.recordedAt.toISOString() })));
    if (!deciding?.status || !VISITED.has(deciding.status)) continue;
    const placeId = deciding.chosenPlaceId ?? deciding.itemPlaceId;
    if (!placeId) continue;
    const key = `${deciding.tripId}:${placeId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      placeId,
      cityPlaceId: deciding.cityPlaceId,
      tripId: deciding.tripId,
      tripTitle: deciding.tripTitle,
      startDate: deciding.startDate,
    });
  }
  return result;
}

/**
 * 使用者去過的地方（每一趟每個地點一筆）。cityPlaceIds 指定時只取這些城市的；
 * exceptTripId 排除一趟（排新行程時不算這一趟自己）。
 */
export async function visitedPlaces(
  db: Db,
  userId: string,
  options: { cityPlaceIds?: readonly string[]; exceptTripId?: string } = {},
): Promise<Visit[]> {
  if (options.cityPlaceIds && !options.cityPlaceIds.length) return [];
  const conditions = [
    eq(tripMembers.userId, userId),
    inArray(items.kind, [...COUNTED_KINDS]),
    ...(options.exceptTripId ? [ne(trips.id, options.exceptTripId)] : []),
    ...(options.cityPlaceIds ? [inArray(tripSegments.cityPlaceId, [...options.cityPlaceIds])] : []),
  ];
  const rows = await db
    .select({
      itemId: items.id,
      tripId: trips.id,
      tripTitle: trips.title,
      startDate: trips.startDate,
      cityPlaceId: tripSegments.cityPlaceId,
      itemPlaceId: items.placeId,
      chosenPlaceId: itemRecords.chosenPlaceId,
      status: itemRecords.status,
      recordedAt: itemRecords.recordedAt,
    })
    .from(itemRecords)
    .innerJoin(items, eq(items.id, itemRecords.itemId))
    .innerJoin(trips, eq(trips.id, itemRecords.tripId))
    .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
    .innerJoin(dayVariants, eq(dayVariants.id, items.variantId))
    .innerJoin(tripDays, eq(tripDays.id, dayVariants.dayId))
    .innerJoin(tripSegments, eq(tripSegments.id, tripDays.segmentId))
    .where(and(...conditions));
  const visits = visitsFromRecords(rows);
  if (!visits.length) return [];
  const ids = [...new Set(visits.flatMap((v) => [v.placeId, v.cityPlaceId]))];
  const placeRows = await db.select({ id: places.id, name: places.name, kind: places.kind }).from(places).where(inArray(places.id, ids));
  const byId = new Map(placeRows.map((p) => [p.id, p]));
  return visits
    .filter((v) => {
      const kind = byId.get(v.placeId)?.kind;
      return kind !== "city" && kind !== "area";
    })
    .map((v) => ({ ...v, placeName: byId.get(v.placeId)?.name ?? "", cityName: byId.get(v.cityPlaceId)?.name ?? "" }));
}

/**
 * 在某一趟行程裡，每個地點是第幾次造訪：1 加上「比這趟早出發的其他行程」中去過的趟數。
 * 只回傳二訪以上的地點。不碰資料庫。
 */
export function visitOrdinals(visits: readonly Visit[], trip: { id: string; startDate: string }) {
  const earlier = new Map<string, Set<string>>();
  for (const visit of visits) {
    if (visit.tripId === trip.id) continue;
    if (visit.startDate > trip.startDate || (visit.startDate === trip.startDate && visit.tripId > trip.id)) continue;
    earlier.set(visit.placeId, (earlier.get(visit.placeId) ?? new Set()).add(visit.tripId));
  }
  const result = new Map<string, number>();
  for (const [placeId, tripIds] of earlier) result.set(placeId, tripIds.size + 1);
  return result;
}

/** 這位使用者在某趟行程裡的造訪次數（二訪以上），以地點識別碼為鍵。 */
export async function tripVisitOrdinals(db: Db, userId: string, trip: { id: string; startDate: string }) {
  return visitOrdinals(await visitedPlaces(db, userId), trip);
}

/** 排新行程時給 AI 的背景：這位使用者在這趟各城市去過的地方。沒有時回傳空字串。 */
export function describeVisitsForAi(visits: readonly Visit[]) {
  if (!visits.length) return "";
  const byCity = new Map<string, Map<string, { name: string; trips: Set<string>; years: Set<string> }>>();
  for (const visit of visits) {
    const city = byCity.get(visit.cityName) ?? new Map();
    byCity.set(visit.cityName, city);
    const entry = city.get(visit.placeId) ?? { name: visit.placeName, trips: new Set<string>(), years: new Set<string>() };
    entry.trips.add(visit.tripId);
    entry.years.add(visit.startDate.slice(0, 4));
    city.set(visit.placeId, entry);
  }
  const lines = ["使用者以前在這些城市去過的地方（依旅途記錄；括號內是去過幾次與年份）："];
  for (const [city, entries] of byCity) {
    const list = [...entries.values()].map((e) => `${e.name}（${e.trips.size} 次，${[...e.years].sort().join("、")}）`);
    lines.push(`- ${city || "城市"}：${list.join("、")}`);
  }
  return lines.join("\n");
}
