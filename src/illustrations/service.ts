import { randomUUID } from "node:crypto";

import { and, eq, inArray, like, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { placeIllustrations, places, quotas, usageEvents } from "@/db/schema";
import { putObject, signedObjectUrl, type StorageConfig } from "@/storage/s3";

import type { ImageProvider, ImageProviderId } from "./provider";

// 景點示意插畫（T23）：每個地點只生成一次，跨行程共用；結果壓縮成 WebP 存到 R2（儲存桶不公開），
// 畫面只拿到限時簽章網址。每趟行程有生成次數上限（quota.trip_images）。
// 提示詞只用 AI 或使用者寫的名稱，不用地圖服務的任何內容，也不送座標。

/** 插畫風格版本：B 線稿淡彩第一版。改提示詞時遞增，舊圖仍可顯示。 */
export const STYLE = "b1";
export const styleVersion = (provider: ImageProviderId) => `${STYLE}-${provider}`;

export const DEFAULT_TRIP_IMAGES_LIMIT = 80;
/** 簽章網址的有效時間。離線時 Service Worker 依路徑（不含簽章）取用存下的圖。 */
export const SIGNED_URL_SECONDS = 24 * 3600;

export class IllustrationQuotaError extends Error {
  constructor(public readonly limit: number) {
    super(`這趟行程的示意圖已達上限（${limit} 張），已生成的圖仍會顯示。`);
    this.name = "IllustrationQuotaError";
  }
}

export type IllustrationUrls = { url: string; thumbUrl: string; provider: ImageProviderId };

type PromptPlace = {
  name: string;
  englishName: string | null;
  localName: string | null;
  kind: string;
  cityName: string | null;
  cityEnglishName: string | null;
  countryCode: string | null;
};

const SUBJECT: Record<string, string> = {
  restaurant: "the storefront and a signature dish of",
  cafe: "the storefront and a drink of",
  market: "the stalls and atmosphere of",
  shop: "the storefront of",
  hotel: "the exterior of",
  station: "the exterior of",
  airport: "the terminal of",
  activity: "a representative scene of",
  area: "a representative street scene of",
  city: "a representative scene of",
};

/** 同一組風格描述，兩家服務共用，便於比較。 */
export function illustrationPrompt(place: PromptPlace) {
  const names = [place.englishName, place.localName, place.name].filter((n, i, all): n is string => !!n && all.indexOf(n) === i);
  const city = place.cityEnglishName || place.cityName;
  const where = [city, place.countryCode].filter(Boolean).join(", ");
  return [
    `A travel sketchbook illustration of ${SUBJECT[place.kind] ?? ""} ${names.join(" / ")}${where ? ` in ${where}` : ""}.`.replace(/\s+/g, " "),
    "Style: loose hand-drawn ink line art with light, transparent watercolor wash; soft muted palette; generous white paper background; airy and calm.",
    "Landscape composition, the subject recognizable but simplified, no close-up faces.",
    "No text, no letters, no signs with writing, no logos, no watermark, no border, no frame.",
  ].join(" ");
}

async function tripImagesLimit(db: Db) {
  const [row] = await db.select({ limit: quotas.limit }).from(quotas).where(eq(quotas.scope, "trip_images"));
  return row?.limit ?? DEFAULT_TRIP_IMAGES_LIMIT;
}

export async function tripImagesUsage(db: Db, tripId: string) {
  const [row] = await db
    .select({ used: sql<number>`coalesce(sum(${usageEvents.units}), 0)::int` })
    .from(usageEvents)
    .where(and(eq(usageEvents.tripId, tripId), eq(usageEvents.kind, "image")));
  return { used: row.used, limit: await tripImagesLimit(db) };
}

/** 壓縮成大圖與縮圖（WebP），不保存服務回傳的原始檔。 */
export async function compressIllustration(data: Uint8Array) {
  // 只在生成時載入影像處理套件，一般頁面不需要。
  const { default: sharp } = await import("sharp");
  const source = sharp(Buffer.from(data)).rotate();
  const [main, thumb] = await Promise.all([
    source.clone().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(),
    source.clone().resize({ width: 480, withoutEnlargement: true }).webp({ quality: 72 }).toBuffer(),
  ]);
  return { main: new Uint8Array(main), thumb: new Uint8Array(thumb) };
}

export type GenerateResult = { status: "created" | "exists"; provider: ImageProviderId };

/**
 * 為一個地點生成示意圖。已有任何一張（同一風格）就不再生成；force 只給管理者試產比較用，
 * 會以指定的服務重新生成並取代該服務的舊圖。生成前先記一次用量，達上限時丟出 IllustrationQuotaError。
 */
export async function generatePlaceIllustration(
  db: Db,
  input: {
    tripId: string;
    userId: string;
    placeId: string;
    provider: ImageProvider;
    storage: StorageConfig;
    force?: boolean;
    now?: Date;
    fetchImpl?: typeof fetch;
  },
): Promise<GenerateResult> {
  const style = styleVersion(input.provider.id);
  const existing = await db
    .select({ styleVersion: placeIllustrations.styleVersion })
    .from(placeIllustrations)
    .where(and(eq(placeIllustrations.placeId, input.placeId), like(placeIllustrations.styleVersion, `${STYLE}-%`)));
  if (!input.force && existing.length > 0) {
    return { status: "exists", provider: existing[0].styleVersion.slice(STYLE.length + 1) as ImageProviderId };
  }

  const [place] = await db.select().from(places).where(eq(places.id, input.placeId));
  if (!place) throw new Error("找不到地點");
  const [city] = place.cityPlaceId ? await db.select().from(places).where(eq(places.id, place.cityPlaceId)) : [];

  const { used, limit } = await tripImagesUsage(db, input.tripId);
  if (used >= limit) throw new IllustrationQuotaError(limit);
  await db.insert(usageEvents).values({ userId: input.userId, tripId: input.tripId, kind: "image", units: 1, at: input.now ?? new Date() });

  const image = await input.provider.generate(
    illustrationPrompt({
      name: place.name,
      englishName: place.englishName,
      localName: place.localName,
      kind: place.kind,
      cityName: city?.name ?? null,
      cityEnglishName: city?.englishName ?? null,
      countryCode: place.countryCode ?? city?.countryCode ?? null,
    }),
  );
  const { main, thumb } = await compressIllustration(image.data);
  const base = `illustrations/${input.placeId}/${style}-${randomUUID().slice(0, 8)}`;
  await putObject(input.storage, `${base}.webp`, main, "image/webp", input.fetchImpl);
  await putObject(input.storage, `${base}-thumb.webp`, thumb, "image/webp", input.fetchImpl);

  const now = input.now ?? new Date();
  await db
    .insert(placeIllustrations)
    .values({ placeId: input.placeId, storageKey: `${base}.webp`, thumbKey: `${base}-thumb.webp`, styleVersion: style, generatedAt: now })
    .onConflictDoUpdate({
      target: [placeIllustrations.placeId, placeIllustrations.styleVersion],
      set: { storageKey: `${base}.webp`, thumbKey: `${base}-thumb.webp`, generatedAt: now },
    });
  return { status: "created", provider: input.provider.id };
}

/** 各地點要顯示的示意圖（優先用採用中的服務那一張），附限時網址。沒有儲存設定時回傳空的。 */
export async function illustrationsFor(
  db: Db,
  placeIds: string[],
  storage: StorageConfig | null,
  prefer: ImageProviderId | null,
  now = new Date(),
) {
  const result = new Map<string, IllustrationUrls & { all: Partial<Record<ImageProviderId, { url: string; thumbUrl: string }>> }>();
  if (!storage || placeIds.length === 0) return result;
  const rows = await db
    .select()
    .from(placeIllustrations)
    .where(and(inArray(placeIllustrations.placeId, placeIds), like(placeIllustrations.styleVersion, `${STYLE}-%`)));
  const sign = (key: string) => signedObjectUrl(storage, key, SIGNED_URL_SECONDS, now);
  for (const row of rows.sort((a, b) => a.generatedAt.getTime() - b.generatedAt.getTime())) {
    const provider = row.styleVersion.slice(STYLE.length + 1) as ImageProviderId;
    const urls = { url: sign(row.storageKey), thumbUrl: sign(row.thumbKey) };
    const current = result.get(row.placeId);
    const all = { ...current?.all, [provider]: urls };
    const keep = current && current.provider === prefer && provider !== prefer;
    result.set(row.placeId, keep ? { ...current, all } : { ...urls, provider, all });
  }
  return result;
}
