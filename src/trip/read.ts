import { asc, eq, inArray, sql } from "drizzle-orm";

import type { Actor } from "@/auth/permissions";
import { getTripAccess, listViewableTripIds } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, transitLines, tripMembers, trips, tripSegments, users } from "@/db/schema";

import { getTripView } from "./core";

// 畫面用的讀取查詢。只讀不寫；呼叫前不需再檢查權限，這裡已經依 Actor 過濾。

export type TripSummary = {
  id: string;
  title: string;
  startDate: string;
  timezone: string;
  totalNights: number;
  role: "owner" | "editor" | "guest";
  cities: string[];
};

/** 某人可以檢視的行程，依出發日由近到遠排列（最新的在前）。 */
export async function listTripSummaries(db: Db, actor: Actor): Promise<TripSummary[]> {
  const ids = await listViewableTripIds(db, actor);
  if (ids.length === 0) return [];
  const rows = await db.select().from(trips).where(inArray(trips.id, ids));
  const roles =
    actor.kind === "user"
      ? await db
          .select({ tripId: tripMembers.tripId, role: tripMembers.role })
          .from(tripMembers)
          .where(eq(tripMembers.userId, actor.userId))
      : [];
  const segments = await db
    .select({ tripId: tripSegments.tripId, order: tripSegments.order, city: places.name })
    .from(tripSegments)
    .innerJoin(places, eq(places.id, tripSegments.cityPlaceId))
    .where(inArray(tripSegments.tripId, ids))
    .orderBy(asc(tripSegments.order));
  return rows
    .map((trip) => ({
      id: trip.id,
      title: trip.title,
      startDate: trip.startDate,
      timezone: trip.timezone,
      totalNights: trip.totalNights,
      role: roles.find((r) => r.tripId === trip.id)?.role ?? ("guest" as const),
      cities: segments.filter((s) => s.tripId === trip.id).map((s) => s.city),
    }))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

/** 行程頁需要的資料；沒有檢視權限時回傳 null（與行程不存在相同）。 */
export async function getTripPage(db: Db, actor: Actor, tripId: string) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.view")) return null;
  const view = await getTripView(db, tripId);
  const cityIds = view.segments.map((s) => s.cityPlaceId);
  const cities = await db
    .select({ id: places.id, name: places.name, localName: places.localName })
    .from(places)
    .where(inArray(places.id, cityIds));
  const members = access.can("trip.manageMembers") || access.canSee("memberNames")
    ? await db
        .select({ userId: users.id, name: users.name, email: users.email, role: tripMembers.role })
        .from(tripMembers)
        .innerJoin(users, eq(users.id, tripMembers.userId))
        .where(eq(tripMembers.tripId, tripId))
        .orderBy(asc(tripMembers.createdAt))
    : [];
  return {
    access: {
      role: access.role,
      canEdit: access.can("trip.edit"),
      canManageMembers: access.can("trip.manageMembers"),
    },
    trip: view.trip,
    segments: view.segments.map((segment) => ({
      id: segment.id,
      nights: segment.nights,
      city: cities.find((c) => c.id === segment.cityPlaceId) ?? { id: segment.cityPlaceId, name: "（未知城市）", localName: null },
      suggestedNightsMin: segment.suggestedNightsMin,
      suggestedNightsMax: segment.suggestedNightsMax,
      suggestionReason: segment.suggestionReason,
      arrival: segment.arrival,
      note: segment.note,
      dayCount: segment.days.length,
    })),
    unscheduledCount: view.unscheduled.length,
    members,
  };
}

export type TripPage = NonNullable<Awaited<ReturnType<typeof getTripPage>>>;

/** 每日畫面需要的資料：每天的版本與項目、未排入、項目引用的地點與交通路線名稱。 */
export async function getTripDays(db: Db, actor: Actor, tripId: string) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.view")) return null;
  const view = await getTripView(db, tripId);

  const allItems = [
    ...view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items))),
    ...view.unscheduled,
  ];
  const placeIds = new Set<string>(view.segments.map((s) => s.cityPlaceId));
  for (const item of allItems) {
    if (item.placeId) placeIds.add(item.placeId);
    for (const id of item.choicePlaceIds ?? []) placeIds.add(id);
  }
  const placeRows = placeIds.size
    ? await db
        .select({
          id: places.id,
          name: places.name,
          localName: places.localName,
          verified: sql<boolean>`${places.verification} = 'verified'`,
          providerPlaceId: places.providerPlaceId,
          geoLat: places.geoLat,
          geoLng: places.geoLng,
        })
        .from(places)
        .where(inArray(places.id, [...placeIds]))
    : [];
  const lines = await db
    .select({ id: transitLines.id, name: transitLines.name, mode: transitLines.mode, color: transitLines.color })
    .from(transitLines)
    .where(eq(transitLines.tripId, tripId));
  const placeName = (id: string) =>
    placeRows.find((p) => p.id === id) ?? {
      id,
      name: "（未知地點）",
      localName: null,
      verified: false,
      providerPlaceId: null,
      geoLat: null,
      geoLng: null,
    };

  return {
    access: { role: access.role, canEdit: access.can("trip.edit") },
    trip: view.trip,
    segments: view.segments.map((segment, index) => ({
      id: segment.id,
      index,
      nights: segment.nights,
      city: placeName(segment.cityPlaceId),
      days: segment.days.map((day) => ({
        id: day.id,
        dayIndex: day.dayIndex,
        date: day.date,
        weather: day.weather,
        variants: day.variants.map((variant) => ({
          id: variant.id,
          isPrimary: variant.isPrimary,
          label: variant.label,
          title: variant.title,
          localTitle: variant.localTitle,
          summary: variant.summary,
          condition: variant.condition,
          items: variant.items,
        })),
      })),
    })),
    unscheduled: view.unscheduled,
    places: Object.fromEntries(placeRows.map((p) => [p.id, p])),
    lines: Object.fromEntries(lines.map((l) => [l.id, l])),
  };
}

export type TripDays = NonNullable<Awaited<ReturnType<typeof getTripDays>>>;
export type DayItem = TripDays["unscheduled"][number];
