import tzLookup from "@photostructure/tz-lookup";
import { and, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { QUOTA_DEFAULTS, quotaLimit } from "@/usage/quotas";
import { GEO_CACHE_MAX_AGE_DAYS, isGeoCacheExpired } from "@/db/rules";
import { placeLookups, places, usageEvents } from "@/db/schema";

import { isShortMapsLink, parsePlaceInput } from "./links";
import { type LatLng, type PlacesProvider, PlacesProviderError } from "./provider";

// 地點服務（T7）：以名稱或連結查詢地圖地點服務，建立或沿用 Place。
//
// - 同一段查詢文字只呼叫外部服務一次（place_lookup 快取，查不到也記下）。
// - 每次呼叫外部服務記一筆用量（usage_event，kind = places）；每趟行程有查詢上限。
// - 名稱一律用使用者或 AI 寫的文字，不取自地圖服務；座標是 30 天快取。
// - 查不到、沒有設定地圖服務、或服務暫時無法使用時，建為未驗證的地點，不擋住使用者。

export const DEFAULT_TRIP_PLACES_LIMIT = QUOTA_DEFAULTS.trip_places;

export class PlaceQuotaError extends Error {
  constructor(public readonly limit: number) {
    super(`這趟行程的地點查詢已達上限（${limit} 次），新地點會先建為「未驗證」，可之後再補查。`);
    this.name = "PlaceQuotaError";
  }
}

type PlaceKind = (typeof places.$inferInsert)["kind"];

export type ResolveInput = {
  /** 使用者輸入的名稱或 Google 地圖連結。 */
  input: string;
  kind: PlaceKind;
  /** 顯示名稱；未提供時用輸入文字（連結則用連結裡的名稱）。 */
  name?: string;
  /** 用量計在哪一趟行程（願望清單等不屬於行程的查詢為 null）。 */
  tripId: string | null;
  userId: string;
  /** 查詢時偏向的位置，例如所屬城市的座標。 */
  near?: LatLng;
};

export type ResolveResult = {
  placeId: string;
  verified: boolean;
  /** 建為未驗證時的原因，可顯示給使用者。 */
  notice?: string;
  location?: LatLng;
};

export type PlaceServiceDeps = {
  provider: PlacesProvider | null;
  /** 展開短網址；預設以 fetch 跟隨轉址。測試時可替換。 */
  expandShortLink?: (url: string) => Promise<string>;
  now?: () => Date;
};

/** 連結帶座標時的搜尋半徑（公尺）：分享連結的座標就在那一家附近。 */
const PINNED_RADIUS = 300;

const normalizeQuery = (text: string) => text.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

async function defaultExpand(url: string) {
  const response = await fetch(url, { redirect: "manual" });
  return response.headers.get("location") ?? url;
}

async function tripLimit(db: Db) {
  return quotaLimit(db, "trip_places");
}

/** 這趟行程已用掉的地點查詢次數。 */
export async function tripPlacesUsage(db: Db, tripId: string) {
  const [row] = await db
    .select({ used: sql<number>`coalesce(sum(${usageEvents.units}), 0)::int` })
    .from(usageEvents)
    .where(and(eq(usageEvents.tripId, tripId), eq(usageEvents.kind, "places")));
  return row.used;
}

async function chargeOrThrow(db: Db, input: ResolveInput, units: number) {
  if (input.tripId) {
    const limit = await tripLimit(db);
    if ((await tripPlacesUsage(db, input.tripId)) + units > limit) throw new PlaceQuotaError(limit);
  }
  await db.insert(usageEvents).values({ userId: input.userId, tripId: input.tripId, kind: "places", units });
}

async function findByProviderId(db: Db, provider: string, providerPlaceId: string) {
  const [row] = await db
    .select()
    .from(places)
    .where(and(eq(places.provider, provider), eq(places.providerPlaceId, providerPlaceId)));
  return row;
}

async function createUnverified(db: Db, input: ResolveInput, name: string, notice?: string): Promise<ResolveResult> {
  // 同類型、同名的未驗證地點沿用同一筆，避免重複。
  const [existing] = await db
    .select({ id: places.id })
    .from(places)
    .where(and(eq(places.kind, input.kind), eq(places.name, name), isNull(places.providerPlaceId)))
    .limit(1);
  if (existing) return { placeId: existing.id, verified: false, notice };
  const [row] = await db
    .insert(places)
    .values({ kind: input.kind, name, verification: "unverified" })
    .returning({ id: places.id });
  return { placeId: row.id, verified: false, notice };
}

export async function resolvePlace(db: Db, deps: PlaceServiceDeps, input: ResolveInput): Promise<ResolveResult> {
  const now = deps.now ?? (() => new Date());
  let raw = input.input.trim();
  if (!raw) throw new PlacesProviderError("請輸入地點名稱或地圖連結");
  if (isShortMapsLink(raw)) raw = await (deps.expandShortLink ?? defaultExpand)(raw).catch(() => raw);
  const parsed = parsePlaceInput(raw);
  const name = (input.name?.trim() || (parsed.type === "link" ? parsed.name : parsed.text) || raw).slice(0, 120);
  const provider = deps.provider;
  if (!provider) return createUnverified(db, input, name, "尚未設定地圖服務，地點先建為未驗證");

  try {
    let providerPlaceId = parsed.type === "link" ? parsed.providerPlaceId : undefined;
    if (!providerPlaceId) {
      // 連結帶有座標時（地圖上點的那一家），只在附近找同名的地點，快取也依位置區分，
      // 避免連鎖店對到別的分店。
      const pinned = parsed.type === "link" ? parsed.near : undefined;
      const text = normalizeQuery(parsed.type === "link" ? (parsed.name ?? raw) : parsed.text);
      const query = pinned ? `${text} @${pinned.lat.toFixed(3)},${pinned.lng.toFixed(3)}` : text;
      const [cached] = await db
        .select()
        .from(placeLookups)
        .where(and(eq(placeLookups.provider, provider.name), eq(placeLookups.query, query)));
      if (cached) {
        if (!cached.providerPlaceId) return createUnverified(db, input, name, "地圖服務找不到這個地點，先建為未驗證");
        providerPlaceId = cached.providerPlaceId;
      } else {
        await chargeOrThrow(db, input, 1);
        const near = pinned ?? input.near;
        const [first] = await provider.searchText(text, near ? { bias: near, ...(pinned ? { radius: PINNED_RADIUS } : {}) } : undefined);
        await db
          .insert(placeLookups)
          .values({ provider: provider.name, query, providerPlaceId: first ?? null })
          .onConflictDoNothing();
        if (!first) return createUnverified(db, input, name, "地圖服務找不到這個地點，先建為未驗證");
        providerPlaceId = first;
      }
    }

    const existing = await findByProviderId(db, provider.name, providerPlaceId);
    if (existing) {
      const fresh = existing.geoFetchedAt && !isGeoCacheExpired(existing.geoFetchedAt, now());
      if (fresh) {
        return { placeId: existing.id, verified: true, location: { lat: existing.geoLat!, lng: existing.geoLng! } };
      }
      const location = await fetchLocation(db, provider, input, providerPlaceId);
      await db
        .update(places)
        .set({ verifiedAt: now(), ...geoColumns(location, now()) })
        .where(eq(places.id, existing.id));
      return { placeId: existing.id, verified: true, location: location ?? undefined };
    }

    const location = await fetchLocation(db, provider, input, providerPlaceId);
    const [row] = await db
      .insert(places)
      .values({
        kind: input.kind,
        name,
        verification: "verified",
        provider: provider.name,
        providerPlaceId,
        verifiedAt: now(),
        ...geoColumns(location, now()),
      })
      .onConflictDoNothing()
      .returning({ id: places.id });
    // 同時有兩個請求建立同一地點時，沿用先建好的那一筆。
    const placeId = row?.id ?? (await findByProviderId(db, provider.name, providerPlaceId))!.id;
    return { placeId, verified: true, location: location ?? undefined };
  } catch (error) {
    if (error instanceof PlaceQuotaError) return createUnverified(db, input, name, error.message);
    if (error instanceof PlacesProviderError) return createUnverified(db, input, name, `${error.message}，地點先建為未驗證`);
    throw error;
  }
}

async function fetchLocation(db: Db, provider: PlacesProvider, input: ResolveInput, providerPlaceId: string) {
  await chargeOrThrow(db, input, 1);
  return provider.getLocation(providerPlaceId);
}

function geoColumns(location: LatLng | null, fetchedAt: Date) {
  return location
    ? { geoLat: location.lat, geoLng: location.lng, geoFetchedAt: fetchedAt }
    : { geoLat: null, geoLng: null, geoFetchedAt: null };
}

/** 依座標判斷時區（離線資料，不呼叫外部服務）。 */
export function timezoneAt(location: LatLng) {
  return tzLookup(location.lat, location.lng);
}

/** 依地圖服務條款，清除取得超過 30 天的座標快取。回傳清除筆數。 */
export async function purgeExpiredGeo(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - GEO_CACHE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
  const rows = await db
    .update(places)
    .set({ geoLat: null, geoLng: null, geoFetchedAt: null })
    .where(and(isNotNull(places.geoFetchedAt), lt(places.geoFetchedAt, cutoff)))
    .returning({ id: places.id });
  return rows.length;
}

// ---------- 出發前更新座標（里程碑三 T31） ----------

const DAY_MS = 24 * 60 * 60 * 1000;

/** 座標在 until 之前是否仍有效（沒有座標，或會在 until 前被清除的，都要重新取得）。 */
export function geoCovers(fetchedAt: Date | null, until: Date) {
  return !!fetchedAt && fetchedAt.getTime() + GEO_CACHE_MAX_AGE_DAYS * DAY_MS >= until.getTime();
}

/** 最早在哪一天更新，座標才能撐到 until（座標快取只有 30 天）。 */
export function earliestGeoRefresh(until: Date) {
  return new Date(until.getTime() - GEO_CACHE_MAX_AGE_DAYS * DAY_MS);
}

/** 這些地點中，經地圖服務驗證過、且座標撐不到 until 的。 */
export async function placesNeedingGeo(db: Db, placeIds: string[], until: Date) {
  if (!placeIds.length) return { verified: 0, unverified: 0, stale: [] as { id: string; provider: string; providerPlaceId: string }[] };
  const rows = await db
    .select({ id: places.id, provider: places.provider, providerPlaceId: places.providerPlaceId, geoFetchedAt: places.geoFetchedAt })
    .from(places)
    .where(inArray(places.id, placeIds));
  const verified = rows.filter((r) => r.provider && r.providerPlaceId);
  return {
    verified: verified.length,
    unverified: rows.length - verified.length,
    stale: verified.filter((r) => !geoCovers(r.geoFetchedAt, until)).map((r) => ({ id: r.id, provider: r.provider!, providerPlaceId: r.providerPlaceId! })),
  };
}

/**
 * 重新取得座標撐不到 until 的地點，每個地點算一次地點查詢（計入這趟行程的上限）。
 * 達上限時停止；個別地點失敗時略過，回傳筆數讓畫面說明。
 */
export async function refreshTripGeo(
  db: Db,
  deps: PlaceServiceDeps,
  input: { tripId: string; userId: string; placeIds: string[]; until: Date },
) {
  const provider = deps.provider;
  if (!provider) throw new PlacesProviderError("尚未設定地圖服務");
  const now = deps.now ?? (() => new Date());
  const { stale } = await placesNeedingGeo(db, input.placeIds, input.until);
  const result = { refreshed: 0, failed: 0, skipped: 0, quotaLimit: null as number | null };
  const charge = { input: "", kind: "sight" as const, tripId: input.tripId, userId: input.userId };
  for (const place of stale) {
    if (place.provider !== provider.name) {
      result.skipped++;
      continue;
    }
    try {
      await chargeOrThrow(db, charge, 1);
      const location = await provider.getLocation(place.providerPlaceId);
      if (!location) {
        result.failed++;
        continue;
      }
      await db.update(places).set(geoColumns(location, now())).where(eq(places.id, place.id));
      result.refreshed++;
    } catch (error) {
      if (error instanceof PlaceQuotaError) {
        result.quotaLimit = error.limit;
        break;
      }
      if (error instanceof PlacesProviderError) {
        result.failed++;
        continue;
      }
      throw error;
    }
  }
  return result;
}
