import { asc, eq, inArray } from "drizzle-orm";

import type { Db } from "@/db/client";
import {
  bookings,
  dayVariants,
  itemRecords,
  items,
  photos,
  places,
  tipSections,
  transitLines,
  tripDays,
  tripMembers,
  tripPlaces,
  trips,
  tripSegments,
  users,
} from "@/db/schema";

// 整趟行程的備份（里程碑三 T31）：出發前匯出一份 JSON 由擁有者自留，以防服務中斷。
// - 內容：行程、城市段、每天、版本、項目、訂位、交通路線、行程資訊、景點卡、旅途記錄、照片的資料列、
//   用到的地點、成員（名稱與信箱）。訂位代號等敏感欄位全部包含，所以只有擁有者能匯出。
// - 不含：地點座標（地圖服務條款：座標只是 30 天的快取）、照片檔案本身（在 R2）、分享連結（含密碼雜湊）、
//   AI 用量與提案、修改紀錄。
// - 還原：src/trip/core.ts 的 restoreTripBackup（指令 scripts/import-trip.ts），保留原本的識別碼。

type PlaceRefs = {
  segments: { cityPlaceId: string }[];
  items: { placeId: string | null; choicePlaceIds: string[] | null }[];
  bookings: { departAirportPlaceId: string | null; arriveAirportPlaceId: string | null; placeId: string | null }[];
  records: { chosenPlaceId: string | null }[];
  cards: { placeId: string }[];
};

function collectPlaceIds({ segments, items: itemRows, bookings: bookingRows, records, cards }: PlaceRefs) {
  const placeIds = new Set<string>();
  const add = (id: string | null | undefined) => id && placeIds.add(id);
  segments.forEach((s) => add(s.cityPlaceId));
  itemRows.forEach((i) => {
    add(i.placeId);
    i.choicePlaceIds?.forEach(add);
  });
  bookingRows.forEach((b) => [b.departAirportPlaceId, b.arriveAirportPlaceId, b.placeId].forEach(add));
  records.forEach((r) => add(r.chosenPlaceId));
  cards.forEach((c) => add(c.placeId));
  return placeIds;
}

/** 這趟行程用到的所有地點（城市、項目、擇一選項、訂位、記錄、景點卡）。出發前更新座標也用這份。 */
export async function tripPlaceIds(db: Db, tripId: string) {
  const segments = await db.select({ cityPlaceId: tripSegments.cityPlaceId }).from(tripSegments).where(eq(tripSegments.tripId, tripId));
  const itemRows = await db.select({ placeId: items.placeId, choicePlaceIds: items.choicePlaceIds }).from(items).where(eq(items.tripId, tripId));
  const bookingRows = await db
    .select({ departAirportPlaceId: bookings.departAirportPlaceId, arriveAirportPlaceId: bookings.arriveAirportPlaceId, placeId: bookings.placeId })
    .from(bookings)
    .where(eq(bookings.tripId, tripId));
  const records = await db.select({ chosenPlaceId: itemRecords.chosenPlaceId }).from(itemRecords).where(eq(itemRecords.tripId, tripId));
  const cards = await db.select({ placeId: tripPlaces.placeId }).from(tripPlaces).where(eq(tripPlaces.tripId, tripId));
  return [...collectPlaceIds({ segments, items: itemRows, bookings: bookingRows, records, cards })];
}

export const BACKUP_FORMAT = "tripworld-trip-backup";
export const BACKUP_VERSION = 1;

export async function exportTripBackup(db: Db, tripId: string, now = new Date()) {
  const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
  if (!trip) return null;
  const members = await db
    .select({ userId: tripMembers.userId, role: tripMembers.role, name: users.name, email: users.email })
    .from(tripMembers)
    .innerJoin(users, eq(users.id, tripMembers.userId))
    .where(eq(tripMembers.tripId, tripId));
  const segments = await db.select().from(tripSegments).where(eq(tripSegments.tripId, tripId)).orderBy(asc(tripSegments.order));
  const days = segments.length ? await db.select().from(tripDays).where(inArray(tripDays.segmentId, segments.map((s) => s.id))) : [];
  const variants = days.length ? await db.select().from(dayVariants).where(inArray(dayVariants.dayId, days.map((d) => d.id))) : [];
  // 願望清單屬於個人，不在備份內。
  const itemRows = (await db.select().from(items).where(eq(items.tripId, tripId))).map((item) => ({ ...item, wishItemId: null }));
  const bookingRows = await db.select().from(bookings).where(eq(bookings.tripId, tripId));
  const lines = await db.select().from(transitLines).where(eq(transitLines.tripId, tripId));
  const tips = await db.select().from(tipSections).where(eq(tipSections.tripId, tripId));
  const cards = await db.select().from(tripPlaces).where(eq(tripPlaces.tripId, tripId));
  const records = await db.select().from(itemRecords).where(eq(itemRecords.tripId, tripId));
  const photoRows = await db.select().from(photos).where(eq(photos.tripId, tripId));

  const placeIds = collectPlaceIds({ segments, items: itemRows, bookings: bookingRows, records, cards });
  let placeRows = placeIds.size ? await db.select().from(places).where(inArray(places.id, [...placeIds])) : [];
  // 地點所屬的城市也帶上（place.city_place_id 沒有外鍵，但畫面會用到）。
  const cityIds = placeRows.map((p) => p.cityPlaceId).filter((id): id is string => !!id && !placeIds.has(id));
  if (cityIds.length) placeRows = [...placeRows, ...(await db.select().from(places).where(inArray(places.id, cityIds)))];

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    trip,
    members,
    places: placeRows.map((p) => ({ ...p, geoLat: null, geoLng: null, geoFetchedAt: null })),
    segments,
    days,
    variants,
    transitLines: lines,
    tipSections: tips,
    bookings: bookingRows,
    items: itemRows,
    itemRecords: records,
    tripPlaces: cards,
    photos: photoRows,
  };
}

export type TripBackup = NonNullable<Awaited<ReturnType<typeof exportTripBackup>>>;
