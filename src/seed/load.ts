import { and, eq, inArray, isNull } from "drizzle-orm";

import type { Arrival } from "@/db/json-types";
import type { Db } from "@/db/client";
import { places, tripMembers, trips, users } from "@/db/schema";
import {
  addBooking,
  addItem,
  addTipSection,
  addTransitLine,
  addVariant,
  checkTrip,
  createTrip,
  getTripView,
  setDayWeather,
  updateSegment,
  updateTrip,
  updateVariant,
  upsertTripPlace,
} from "@/trip/core";

import { bangkok } from "./bangkok";
import { hiroshima } from "./hiroshima";
import type { ArrivalSeed, PlaceSeed, TripSeed } from "./types";

export const seeds = { hiroshima, bangkok } as const satisfies Record<string, TripSeed>;
export type SeedKey = keyof typeof seeds;

/**
 * 種子資料的擁有者。登入功能（T4）完成前沒有真正的使用者，
 * 所以掛在這個固定帳號下；之後可把真正的使用者加為同行成員。
 */
export const SEED_OWNER = {
  id: "seed-owner",
  name: "範例資料",
  email: "seed@tripworld.invalid",
} as const;

export async function ensureSeedOwner(db: Db) {
  await db.insert(users).values(SEED_OWNER).onConflictDoNothing();
  return SEED_OWNER.id;
}

/**
 * 地點是跨行程共用的資料。尚未接上地點服務，種子資料的地點一律為未驗證，
 * 以「類型、名稱、國家」辨識；重複載入時沿用同一筆。
 */
async function ensurePlace(db: Db, seed: PlaceSeed) {
  const [existing] = await db
    .select({ id: places.id })
    .from(places)
    .where(
      and(
        eq(places.kind, seed.kind),
        eq(places.name, seed.name),
        eq(places.countryCode, seed.countryCode),
        isNull(places.providerPlaceId),
      ),
    )
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(places)
    .values({
      kind: seed.kind,
      name: seed.name,
      localName: seed.localName,
      addressNote: seed.addressNote,
      countryCode: seed.countryCode,
      verification: "unverified",
    })
    .returning({ id: places.id });
  return created.id;
}

/** 刪除先前由同一份種子資料建立的行程（擁有者是種子帳號且名稱相同）。 */
async function removePreviousLoad(db: Db, ownerId: string, title: string) {
  const previous = await db
    .select({ id: trips.id })
    .from(trips)
    .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
    .where(and(eq(trips.title, title), eq(tripMembers.userId, ownerId), eq(tripMembers.role, "owner")));
  if (previous.length) {
    await db.delete(trips).where(inArray(trips.id, previous.map((p) => p.id)));
  }
}

function lookup(map: Record<string, string>, key: string, what: string) {
  const value = map[key];
  if (!value) throw new Error(`種子資料引用了不存在的${what}：${key}`);
  return value;
}

/** 這位擁有者名下是否已有同名行程。 */
async function hasTripTitled(db: Db, ownerId: string, title: string) {
  const [row] = await db
    .select({ id: trips.id })
    .from(trips)
    .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
    .where(and(eq(trips.title, title), eq(tripMembers.userId, ownerId), eq(tripMembers.role, "owner")))
    .limit(1);
  return !!row;
}

/**
 * 把尚未載入的範例行程加到某位使用者名下（管理頁使用）。
 * 已有同名行程就略過，不會覆蓋使用者的修改。回傳新載入的種子代號。
 */
export async function loadMissingSeedsFor(db: Db, ownerId: string) {
  const loaded: SeedKey[] = [];
  for (const key of Object.keys(seeds) as SeedKey[]) {
    if (await hasTripTitled(db, ownerId, seeds[key].trip.title)) continue;
    await loadSeed(db, seeds[key], ownerId);
    loaded.push(key);
  }
  return loaded;
}

/** 載入一份種子資料，回傳行程識別碼。重複執行會先移除上一次載入的同名行程。 */
export async function loadSeed(db: Db, seed: TripSeed, ownerId: string) {
  seed.segments.forEach((segment, index) => {
    const expected = segment.nights + (index === seed.segments.length - 1 ? 1 : 0);
    if (segment.days.length !== expected) {
      throw new Error(`種子資料 ${seed.key} 第 ${index + 1} 段應有 ${expected} 天，實際 ${segment.days.length} 天`);
    }
  });

  await removePreviousLoad(db, ownerId, seed.trip.title);

  const placeIds: Record<string, string> = {};
  for (const [key, place] of Object.entries(seed.places)) {
    placeIds[key] = await ensurePlace(db, place);
  }
  const place = (key: string) => lookup(placeIds, key, "地點");

  const { status, ...tripFields } = seed.trip;
  const tripId = await createTrip(db, ownerId, {
    ...tripFields,
    segments: seed.segments.map((s) => ({ cityPlaceId: place(s.city), nights: s.nights })),
  });
  const view = await getTripView(db, tripId);

  const lineIds: Record<string, string> = {};
  for (const [key, line] of Object.entries(seed.lines ?? {})) {
    lineIds[key] = await addTransitLine(db, tripId, line);
  }
  const arrival = (value?: ArrivalSeed): Arrival | undefined =>
    value && {
      legs: value.legs.map((leg) => ({
        mode: leg.mode,
        lineId: leg.line ? lookup(lineIds, leg.line, "交通路線") : undefined,
        fromStation: leg.from,
        toStation: leg.to,
      })),
      note: value.note,
    };

  const bookingIds: Record<string, string> = {};
  for (const [key, booking] of Object.entries(seed.bookings ?? {})) {
    bookingIds[key] = await addBooking(db, tripId, {
      kind: booking.kind,
      status: booking.status,
      source: "parsed",
      note: booking.note,
      airline: booking.airline,
      flightNumber: booking.flightNumber,
      departAirportPlaceId: booking.departAirport && place(booking.departAirport),
      arriveAirportPlaceId: booking.arriveAirport && place(booking.arriveAirport),
      departAt: booking.departAt ? new Date(booking.departAt) : undefined,
      arriveAt: booking.arriveAt ? new Date(booking.arriveAt) : undefined,
      segmentId: booking.segment === undefined ? undefined : view.segments[booking.segment].id,
      placeId: booking.place && place(booking.place),
    });
  }

  for (const [s, segmentSeed] of seed.segments.entries()) {
    const segment = view.segments[s];
    if (segmentSeed.arrival || segmentSeed.note) {
      await updateSegment(db, tripId, ownerId, segment.id, {
        arrival: arrival(segmentSeed.arrival),
        note: segmentSeed.note,
      });
    }
    for (const [d, daySeed] of segmentSeed.days.entries()) {
      const day = segment.days[d];
      if (daySeed.weather) await setDayWeather(db, tripId, day.id, daySeed.weather);

      const primaryId = day.variants.find((v) => v.isPrimary)!.id;
      const { items: primaryItems, ...primaryFields } = daySeed.primary;
      await updateVariant(db, tripId, ownerId, primaryId, primaryFields);
      const variants = [{ id: primaryId, items: primaryItems }];
      for (const alternative of daySeed.alternatives ?? []) {
        const { items: altItems, ...altFields } = alternative;
        variants.push({ id: await addVariant(db, tripId, ownerId, day.id, altFields), items: altItems });
      }

      for (const variant of variants) {
        for (const item of variant.items) {
          await addItem(db, tripId, ownerId, {
            variantId: variant.id,
            kind: item.kind,
            title: item.title,
            description: item.description,
            time: item.time,
            isKey: item.isKey ?? false,
            placeId: item.place && place(item.place),
            choicePlaceIds: item.choices?.map(place),
            bookingId: item.booking && lookup(bookingIds, item.booking, "訂位"),
            lodgingAction: item.lodgingAction,
            arrival: arrival(item.arrival),
            source: "parsed",
          });
        }
      }
    }
  }

  for (const card of seed.cards ?? []) {
    await upsertTripPlace(db, tripId, {
      placeId: place(card.place),
      area: card.area,
      isMustSee: card.isMustSee ?? false,
      isOptional: card.isOptional ?? false,
      blurb: card.blurb,
      sections: card.sections,
      tips: card.tips,
      ticketInfo: card.ticketInfo,
      hoursInfo: card.hoursInfo,
      infoFetchedAt: card.infoFetchedAt ? new Date(card.infoFetchedAt) : undefined,
      source: "parsed",
    });
  }
  for (const tip of seed.tips ?? []) {
    await addTipSection(db, tripId, tip);
  }

  await updateTrip(db, tripId, ownerId, { status });
  await checkTrip(db, tripId);
  return tripId;
}

/** 載入指定的種子資料（未指定則全部），回傳各行程的識別碼。 */
export async function loadSeeds(db: Db, keys: readonly SeedKey[] = Object.keys(seeds) as SeedKey[]) {
  const ownerId = await ensureSeedOwner(db);
  const result: Partial<Record<SeedKey, string>> = {};
  for (const key of keys) {
    result[key] = await loadSeed(db, seeds[key], ownerId);
  }
  return result;
}
