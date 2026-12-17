import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import type { Actor } from "@/auth/permissions";
import { getTripAccess, listViewableTripIds, roleCan } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { itemRecords, items, photos, places, shareLinks, tipSections, transitLines, tripMembers, tripPlaces, trips, tripSegments, users } from "@/db/schema";

import { addDays } from "@/bookings/arrangement";
import { illustrationSetup } from "@/illustrations/config";
import { illustrationsFor } from "@/illustrations/service";
import { photoUrls } from "@/photos/service";
import { type StorageConfig, storageConfigFromEnv } from "@/storage/s3";

import { getTripView } from "./core";
import { todayIn } from "./today";
import { sortByDeparture } from "./trip-order";
import { tripVisitOrdinals, visitLabel } from "./visits";

// 畫面用的讀取查詢。只讀不寫；呼叫前不需再檢查權限，這裡已經依 Actor 過濾。

export type TripSummary = {
  id: string;
  title: string;
  startDate: string;
  timezone: string;
  totalNights: number;
  role: "owner" | "editor" | "guest";
  /** 由權限模組判斷：可不可以刪除這趟行程（只有擁有者）。 */
  canDelete: boolean;
  cities: string[];
  /** 每日行程已經排了項目（列表點進去直接開每日行程）。 */
  hasDays: boolean;
  /** 依行程時區，今天落在第一天到最後一天之間（列表點進去直接開閱覽頁）。 */
  traveling: boolean;
};

/** 某人可以檢視的行程，依出發日由近到遠排列：旅途中與還沒出發的在前（越快出發越前面），已結束的在後（最近去的在前）。 */
export async function listTripSummaries(db: Db, actor: Actor, now = new Date()): Promise<TripSummary[]> {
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
  const scheduled = await db
    .selectDistinct({ tripId: items.tripId })
    .from(items)
    .where(and(inArray(items.tripId, ids), isNotNull(items.variantId)));
  const summaries = rows.map((trip) => {
    const role = roles.find((r) => r.tripId === trip.id)?.role ?? ("guest" as const);
    const today = todayIn(trip.timezone, now);
    const lastDay = addDays(trip.startDate, trip.totalNights);
    const summary: TripSummary = {
      id: trip.id,
      title: trip.title,
      startDate: trip.startDate,
      timezone: trip.timezone,
      totalNights: trip.totalNights,
      role,
      canDelete: roleCan(role, "trip.delete"),
      cities: segments.filter((s) => s.tripId === trip.id).map((s) => s.city),
      hasDays: scheduled.some((s) => s.tripId === trip.id),
      traveling: today >= trip.startDate && today <= lastDay,
    };
    return { startDate: trip.startDate, ended: today > lastDay, summary };
  });
  return sortByDeparture(summaries).map((s) => s.summary);
}

/** 行程頁需要的資料；沒有檢視權限時回傳 null（與行程不存在相同）。 */
export async function getTripPage(db: Db, actor: Actor, tripId: string) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.view")) return null;
  const view = await getTripView(db, tripId);
  const cityIds = view.segments.map((s) => s.cityPlaceId);
  const cities = await db
    .select({ id: places.id, name: places.name, localName: places.localName, englishName: places.englishName })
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
      canManageShare: access.can("trip.manageShare"),
      canUseAi: access.can("trip.useAi"),
      canExport: access.can("trip.export"),
    },
    trip: view.trip,
    segments: view.segments.map((segment) => ({
      id: segment.id,
      nights: segment.nights,
      city: cities.find((c) => c.id === segment.cityPlaceId) ?? { id: segment.cityPlaceId, name: "（未知城市）", localName: null, englishName: null },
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
    access: { role: access.role, canEdit: access.can("trip.edit"), canUseAi: access.can("trip.useAi"), canRecord: access.can("trip.record") },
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

/** 提案頁的差異說明需要的對照資料：每個識別碼對應的名稱與所在日期。 */
export async function getDescribeContext(db: Db, tripId: string) {
  const view = await getTripView(db, tripId);
  const segmentPlaces = await db
    .select({ id: places.id, name: places.name })
    .from(places)
    .where(inArray(places.id, view.segments.map((s) => s.cityPlaceId)));
  const cityName = (id: string) => segmentPlaces.find((p) => p.id === id)?.name ?? "城市";
  const dayLabel = (date: string) => {
    const [, m, d] = date.split("-").map(Number);
    return `${m}/${d}`;
  };
  const context = {
    segments: {} as Record<string, { city: string; nights: number }>,
    days: {} as Record<string, { label: string }>,
    variants: {} as Record<string, { label: string; dayLabel: string }>,
    items: {} as Record<string, { title: string; where: string }>,
    places: {} as Record<string, { name: string }>,
  };
  const placeIds = new Set<string>(view.segments.map((s) => s.cityPlaceId));
  for (const segment of view.segments) {
    context.segments[segment.id] = { city: cityName(segment.cityPlaceId), nights: segment.nights };
    for (const day of segment.days) {
      const label = `${dayLabel(day.date)}（${cityName(segment.cityPlaceId)}）`;
      context.days[day.id] = { label };
      for (const variant of day.variants) {
        context.variants[variant.id] = { label: variant.label, dayLabel: label };
        for (const item of variant.items) {
          context.items[item.id] = { title: item.title, where: label };
          if (item.placeId) placeIds.add(item.placeId);
        }
      }
    }
  }
  for (const item of view.unscheduled) context.items[item.id] = { title: item.title, where: "未排入" };
  return { view, context, placeIds };
}

const CARD_KINDS = new Set(["sight", "activity", "meal", "shopping"]);

/**
 * 景點頁：這趟行程用到的地點（景點、活動、餐廳、購物）與它們的景點卡。
 * 已有景點卡但不再出現在行程裡的地點也列出。沒有檢視權限時回傳 null。
 */
export async function getTripPlaceCards(
  db: Db,
  actor: Actor,
  tripId: string,
  storage: StorageConfig | null = storageConfigFromEnv(),
  now = new Date(),
) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.view")) return null;
  const view = await getTripView(db, tripId);
  const uses = new Map<string, { dates: string[]; cityPlaceId: string | null; kinds: Set<string> }>();
  const note = (placeId: string, kind: string, date: string | null, cityPlaceId: string | null) => {
    const entry = uses.get(placeId) ?? { dates: [], cityPlaceId, kinds: new Set<string>() };
    if (date && !entry.dates.includes(date)) entry.dates.push(date);
    entry.cityPlaceId ??= cityPlaceId;
    entry.kinds.add(kind);
    uses.set(placeId, entry);
  };
  for (const segment of view.segments) {
    for (const day of segment.days) {
      for (const variant of day.variants) {
        for (const item of variant.items) {
          if (item.placeId && CARD_KINDS.has(item.kind)) note(item.placeId, item.kind, day.date, segment.cityPlaceId);
        }
      }
    }
  }
  for (const item of view.unscheduled) {
    if (item.placeId && CARD_KINDS.has(item.kind)) note(item.placeId, item.kind, null, null);
  }
  const cards = await db.select().from(tripPlaces).where(eq(tripPlaces.tripId, tripId));
  for (const card of cards) if (!uses.has(card.placeId)) uses.set(card.placeId, { dates: [], cityPlaceId: null, kinds: new Set() });

  const ids = [...uses.keys(), ...view.segments.map((s) => s.cityPlaceId)];
  const placeRows = ids.length
    ? await db
        .select({
          id: places.id,
          name: places.name,
          localName: places.localName,
          verification: places.verification,
          provider: places.provider,
          providerPlaceId: places.providerPlaceId,
        })
        .from(places)
        .where(inArray(places.id, ids))
    : [];
  const placeOf = (id: string) => placeRows.find((p) => p.id === id);
  const illustration = illustrationSetup();
  const drawings = await illustrationsFor(db, [...uses.keys()], illustration.storage, illustration.active);
  const photosAt = await photosByPlace(db, tripId, access.canSee("photos") ? storage : null, now);
  const canEdit = access.can("trip.edit");
  // 造訪紀錄（#122）：二訪、三訪的標記，與以前行程寫過的景點卡（沒有卡時可沿用）。只算看的人參加過的行程。
  const userId = actor.kind === "user" ? actor.userId : null;
  const ordinals = userId ? await tripVisitOrdinals(db, userId, { id: tripId, startDate: view.trip.startDate }) : new Map<string, number>();
  const missing = [...uses.keys()].filter((id) => {
    const row = cards.find((c) => c.placeId === id);
    return !row || !hasCardContent(row);
  });
  const previous = userId ? await previousCards(db, userId, tripId, missing) : new Map<string, PreviousCard>();
  const list = [...uses.entries()].map(([placeId, use]) => {
    const place = placeOf(placeId);
    const row = cards.find((c) => c.placeId === placeId) ?? null;
    // 只設了封面照片、還沒寫內容的列不算景點卡。
    const card = row && hasCardContent(row) ? row : null;
    const taken = photosAt.get(placeId) ?? [];
    const cover = row?.coverPhotoId ? (taken.find((p) => p.id === row.coverPhotoId) ?? null) : null;
    return {
      placeId,
      name: place?.name ?? "（未知地點）",
      localName: place?.localName ?? null,
      verified: place?.verification === "verified",
      providerPlaceId: place?.provider === "google" ? (place.providerPlaceId ?? null) : null,
      city: use.cityPlaceId ? (placeOf(use.cityPlaceId)?.name ?? null) : null,
      dates: use.dates.sort(),
      // 示意圖（T23）：限時簽章網址；畫面固定標示「示意圖」。
      illustration: drawings.has(placeId) ? { url: drawings.get(placeId)!.url, thumbUrl: drawings.get(placeId)!.thumbUrl } : null,
      // 去過後改用自己拍的照片（T29）：有封面時畫面以它取代示意圖；可選的照片只給能編輯的人。
      cover: cover && { id: cover.id, url: cover.url, thumbUrl: cover.thumbUrl },
      photoChoices: canEdit ? taken.map((p) => ({ id: p.id, thumbUrl: p.thumbUrl })) : [],
      visit: visitLabel(ordinals.get(placeId)),
      previous: card ? null : (previous.get(placeId) ?? null),
      card: card && {
        area: card.area,
        isMustSee: card.isMustSee,
        isOptional: card.isOptional,
        blurb: card.blurb,
        sections: card.sections,
        tips: card.tips,
        ticketInfo: card.ticketInfo,
        hoursInfo: card.hoursInfo,
        infoFetchedAt: card.infoFetchedAt?.toISOString() ?? null,
        website: card.website,
        source: card.source,
      },
    };
  });
  // 依第一次出現的日期排序，沒排進日子的放最後。
  list.sort((a, b) => (a.dates[0] ?? "9999").localeCompare(b.dates[0] ?? "9999") || a.name.localeCompare(b.name));
  return {
    access: {
      canEdit: access.can("trip.edit"),
      canUseAi: access.can("trip.useAi"),
      canIllustrate: access.can("trip.edit") && illustration.canGenerate,
    },
    places: list,
  };
}

export type TripPlaceCards = NonNullable<Awaited<ReturnType<typeof getTripPlaceCards>>>;

type PreviousCard = {
  tripTitle: string;
  area: string | null;
  blurb: string | null;
  sections: { label: string; body: string }[];
  tips: string[];
  website: string | null;
};

/**
 * 以前的行程寫過的景點卡（#122「不用再從 0 開始」）：同一地點，在這位使用者參加過的其他行程裡，
 * 最近一趟有內容的那張。門票與開放時間會過期，不沿用。
 */
async function previousCards(db: Db, userId: string, tripId: string, placeIds: string[]) {
  const result = new Map<string, PreviousCard>();
  if (!placeIds.length) return result;
  const rows = await db
    .select({ card: tripPlaces, tripTitle: trips.title, tripId: trips.id })
    .from(tripPlaces)
    .innerJoin(trips, eq(trips.id, tripPlaces.tripId))
    .innerJoin(tripMembers, and(eq(tripMembers.tripId, trips.id), eq(tripMembers.userId, userId)))
    .where(and(inArray(tripPlaces.placeId, placeIds), sql`${trips.id} <> ${tripId}`))
    .orderBy(desc(trips.startDate));
  for (const { card, tripTitle } of rows) {
    if (result.has(card.placeId)) continue;
    if (!(card.area || card.blurb || card.sections.length || card.tips.length || card.website)) continue;
    result.set(card.placeId, {
      tripTitle,
      area: card.area,
      blurb: card.blurb,
      sections: card.sections,
      tips: card.tips,
      website: card.website,
    });
  }
  return result;
}

function hasCardContent(row: typeof tripPlaces.$inferSelect) {
  return Boolean(
    row.area || row.blurb || row.sections.length || row.tips.length || row.ticketInfo || row.hoursInfo || row.website || row.isMustSee || row.isOptional,
  );
}

/** 每個地點拍的照片（項目的地點或記錄中實際去的地點），附限時簽章網址；沒有儲存空間或看不到照片時為空。 */
async function photosByPlace(db: Db, tripId: string, storage: StorageConfig | null, now: Date) {
  const byPlace = new Map<string, { id: string; url: string; thumbUrl: string }[]>();
  if (!storage) return byPlace;
  const rows = await db
    .select({ photo: photos, itemPlaceId: items.placeId, chosenPlaceId: itemRecords.chosenPlaceId })
    .from(photos)
    .leftJoin(items, eq(items.id, photos.itemId))
    .leftJoin(itemRecords, eq(itemRecords.id, photos.recordId))
    .where(eq(photos.tripId, tripId))
    .orderBy(asc(photos.takenAt), asc(photos.createdAt), asc(photos.id));
  for (const { photo, itemPlaceId, chosenPlaceId } of rows) {
    const entry = { id: photo.id, ...photoUrls(storage, photo, now) };
    for (const placeId of new Set([itemPlaceId, chosenPlaceId])) {
      if (placeId) byPlace.set(placeId, [...(byPlace.get(placeId) ?? []), entry]);
    }
  }
  return byPlace;
}

/** 行程資訊（交通建議、主題資訊、小提醒），依順序；沒有檢視權限時回傳 null。 */
export async function getTripTips(db: Db, actor: Actor, tripId: string) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.view")) return null;
  const sections = await db
    .select({ id: tipSections.id, title: tipSections.title, localTitle: tipSections.localTitle, lead: tipSections.lead, items: tipSections.items })
    .from(tipSections)
    .where(eq(tipSections.tripId, tripId))
    .orderBy(asc(tipSections.order));
  return { canEdit: access.can("trip.edit"), sections };
}

export type TripTipSection = NonNullable<Awaited<ReturnType<typeof getTripTips>>>["sections"][number];
export type TripPlaceCard = TripPlaceCards["places"][number];

/** 分享連結（只有擁有者看得到）；沒有權限時回傳 null。不回傳密碼雜湊。 */
export async function listShareLinks(db: Db, actor: Actor, tripId: string, now = new Date()) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.manageShare")) return null;
  const rows = await db
    .select({
      id: shareLinks.id,
      slug: shareLinks.slug,
      label: shareLinks.label,
      enabled: shareLinks.enabled,
      revealFields: shareLinks.revealFields,
      lockedUntil: shareLinks.lockedUntil,
      createdAt: shareLinks.createdAt,
    })
    .from(shareLinks)
    .where(eq(shareLinks.tripId, tripId))
    .orderBy(desc(shareLinks.createdAt));
  return rows.map(({ lockedUntil, createdAt, ...row }) => ({
    ...row,
    lockedUntil: lockedUntil && lockedUntil > now ? lockedUntil.toISOString() : null,
    createdAt: createdAt.toISOString(),
  }));
}

export type ShareLinkSummary = NonNullable<Awaited<ReturnType<typeof listShareLinks>>>[number];

/** 某個項目上所有記錄的識別碼（刪除補記項目前逐筆檢查權限用，#124）。不過濾身分，呼叫端要先檢查權限。 */
export async function itemRecordIds(db: Db, tripId: string, itemId: string) {
  const rows = await db
    .select({ id: itemRecords.id })
    .from(itemRecords)
    .where(and(eq(itemRecords.tripId, tripId), eq(itemRecords.itemId, itemId)));
  return rows.map((r) => r.id);
}

/**
 * 整趟行程的旅途記錄（里程碑三 T25），依記錄時刻排列，附記錄者姓名與能不能修改、刪除。
 * 沒有權限時回傳 null。訪客預設看不到記錄（擁有者決定，2026-12-09），回傳空陣列；
 * 開放與否之後由分享設定決定（T29）。
 */
export async function getTripRecords(
  db: Db,
  actor: Actor,
  tripId: string,
  storage: StorageConfig | null = storageConfigFromEnv(),
  now = new Date(),
) {
  const access = await getTripAccess(db, actor, tripId);
  if (!access.can("trip.view")) return null;
  // 訪客（T29）：擁有者在分享設定開放「旅途短文與打卡」「旅途照片」才看得到，預設都不開放。
  const seeNotes = access.canSee("recordNotes");
  const seePhotos = access.canSee("photos");
  if (!seeNotes && !seePhotos) return [];
  const seeNames = access.canSee("memberNames");
  const rows = await db
    .select({
      id: itemRecords.id,
      itemId: itemRecords.itemId,
      status: itemRecords.status,
      chosenPlaceId: itemRecords.chosenPlaceId,
      note: itemRecords.note,
      recordedBy: itemRecords.recordedBy,
      recorderName: users.name,
      recordedAt: itemRecords.recordedAt,
    })
    .from(itemRecords)
    .leftJoin(users, eq(users.id, itemRecords.recordedBy))
    .where(eq(itemRecords.tripId, tripId))
    .orderBy(asc(itemRecords.recordedAt), asc(itemRecords.createdAt), asc(itemRecords.id));
  const userId = actor.kind === "user" ? actor.userId : null;
  const canRecord = access.can("trip.record");
  // 照片（T27）：限時簽章網址；儲存空間沒有設定時不列照片。
  const photoRows = storage && seePhotos
    ? await db
        .select()
        .from(photos)
        .where(eq(photos.tripId, tripId))
        .orderBy(asc(photos.takenAt), asc(photos.createdAt), asc(photos.id))
    : [];
  const photosOf = new Map<string, { id: string; url: string; thumbUrl: string; width: number; height: number; canDelete: boolean }[]>();
  for (const photo of photoRows) {
    if (!photo.recordId) continue;
    const ownPhoto = canRecord && photo.uploaderId !== null && photo.uploaderId === userId;
    photosOf.set(photo.recordId, [
      ...(photosOf.get(photo.recordId) ?? []),
      {
        id: photo.id,
        ...photoUrls(storage!, photo, now),
        width: photo.width,
        height: photo.height,
        canDelete: ownPhoto || (canRecord && access.role === "owner"),
      },
    ]);
  }
  const list = rows.map(({ recordedAt, ...row }) => {
    const own = canRecord && row.recordedBy !== null && row.recordedBy === userId;
    return {
      ...row,
      status: seeNotes ? row.status : null,
      chosenPlaceId: seeNotes ? row.chosenPlaceId : null,
      note: seeNotes ? row.note : null,
      recordedBy: seeNames ? row.recordedBy : null,
      recorderName: seeNames ? row.recorderName : "同行成員",
      recordedAt: recordedAt.toISOString(),
      photos: photosOf.get(row.id) ?? [],
      canEdit: own,
      canDelete: own || (canRecord && access.role === "owner"),
    };
  });
  // 只開放照片時，沒有照片的記錄不列。
  return seeNotes ? list : list.filter((record) => record.photos.length > 0);
}

export type TripRecord = NonNullable<Awaited<ReturnType<typeof getTripRecords>>>[number];
