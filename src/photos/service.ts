import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import type { Db } from "@/db/client";
import { quotas } from "@/db/schema";
import { deleteObject, putObject, signedObjectUrl, type StorageConfig } from "@/storage/s3";
import { addPhoto, existingPhoto, StorageQuotaError, tripPhotoBytes, TripRuleError } from "@/trip/core";

// 旅途照片（里程碑三 T27）。
// - 手機端先縮小再上傳（src/photos/client.ts）；伺服器一律重新壓縮成 WebP 大圖（長邊 1600）與縮圖（長邊 480），
//   不保存收到的檔案，也不保留任何中繼資料（含 GPS 位置）。拍攝時間由手機端讀出後另外傳來。
// - 存到 R2（儲存桶不公開），畫面只拿到限時簽章網址。
// - 每趟行程有容量上限（quota.trip_storage，單位 MB，預設 2048）。

export const DEFAULT_TRIP_STORAGE_MB = 2048;
/** 一次請求收的檔案上限（Vercel 函式的請求上限約 4.5 MB）。 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const PHOTO_URL_SECONDS = 24 * 3600;
const MAIN_EDGE = 1600;
const THUMB_EDGE = 480;
const ACCEPTED = new Set(["jpeg", "png", "webp"]);

export async function tripStorageLimitMb(db: Db) {
  const [row] = await db.select({ limit: quotas.limit }).from(quotas).where(eq(quotas.scope, "trip_storage"));
  return row?.limit ?? DEFAULT_TRIP_STORAGE_MB;
}

export async function tripStorageUsage(db: Db, tripId: string) {
  return { usedBytes: await tripPhotoBytes(db, tripId), limitMb: await tripStorageLimitMb(db) };
}

/** 重新壓縮：依拍攝方向轉正，輸出不含中繼資料（sharp 預設不寫入 EXIF、GPS）。 */
export async function compressPhoto(data: Uint8Array) {
  const { default: sharp } = await import("sharp");
  let format: string | undefined;
  try {
    format = (await sharp(Buffer.from(data)).metadata()).format;
  } catch {
    throw new TripRuleError("無法讀取這張照片");
  }
  if (!format || !ACCEPTED.has(format)) throw new TripRuleError("只支援 JPG、PNG、WebP 照片");
  const source = sharp(Buffer.from(data)).rotate();
  const fit = (edge: number) => ({ width: edge, height: edge, fit: "inside" as const, withoutEnlargement: true });
  const [main, thumb] = await Promise.all([
    source.clone().resize(fit(MAIN_EDGE)).webp({ quality: 80 }).toBuffer({ resolveWithObject: true }),
    source.clone().resize(fit(THUMB_EDGE)).webp({ quality: 72 }).toBuffer(),
  ]);
  return { main: main.data, thumb, width: main.info.width, height: main.info.height };
}

/**
 * 當地時間（照片 EXIF 的拍攝時間，沒有時區）依行程時區換成時刻。格式不對時回傳 undefined。
 * 例：「2027-02-04T10:15:00」在 Europe/Lisbon 是 2027-02-04T10:15:00Z。
 */
export function zonedLocalToUtc(local: string, timezone: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(local);
  if (!match) return undefined;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  if (Number.isNaN(asUtc)) return undefined;
  const offsetAt = (instant: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(instant))
        .map((p) => [p.type, p.value]),
    );
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - instant;
  };
  // 用猜測的時刻求時差，再修正一次（處理日光節約的邊界）。
  let instant = asUtc - offsetAt(asUtc);
  instant = asUtc - offsetAt(instant);
  return new Date(instant);
}

export type UploadInput = {
  tripId: string;
  timezone: string;
  actorId: string;
  itemId: string;
  /** 手機端產生的照片識別碼；重送同一張時不再壓縮與存檔（離線記錄 T28）。 */
  photoId?: string;
  recordId?: string;
  data: Uint8Array;
  /** 手機端從 EXIF 讀出的拍攝時間（當地時間，無時區）。 */
  takenLocal?: string;
};

/** 壓縮、存檔、寫入資料列。資料列寫入失敗（例如超過容量）時刪掉剛存的檔案。 */
export async function uploadTripPhoto(db: Db, storage: StorageConfig, input: UploadInput, fetchImpl: typeof fetch = fetch) {
  if (input.data.byteLength > MAX_UPLOAD_BYTES) throw new TripRuleError("照片太大（上限 4 MB）");
  if (input.photoId) {
    const existing = await existingPhoto(db, input.photoId, input.tripId, input.actorId);
    if (existing) return existing;
  }
  const limitMb = await tripStorageLimitMb(db);
  // 先粗估一次，避免明顯超過時還要壓縮與上傳；正式的檢查在寫入時（鎖住行程）。
  if ((await tripPhotoBytes(db, input.tripId)) >= limitMb * 1024 * 1024) throw new StorageQuotaError(limitMb);

  const { main, thumb, width, height } = await compressPhoto(input.data);
  const base = `photos/${input.tripId}/${randomUUID()}`;
  const keys = [`${base}.webp`, `${base}-thumb.webp`];
  try {
    await putObject(storage, keys[0], main, "image/webp", fetchImpl);
    await putObject(storage, keys[1], thumb, "image/webp", fetchImpl);
    const result = await addPhoto(
      db,
      input.tripId,
      input.actorId,
      input.itemId,
      {
        id: input.photoId,
        recordId: input.recordId,
        storageKey: keys[0],
        thumbKey: keys[1],
        width,
        height,
        bytes: main.byteLength + thumb.byteLength,
        takenAt: input.takenLocal ? zonedLocalToUtc(input.takenLocal, input.timezone) : undefined,
      },
      limitMb,
    );
    // 同一張同時重送兩次：後到的那次不留檔案。
    if (result.duplicate) await removePhotoFiles(storage, keys, fetchImpl);
    return { photoId: result.photoId, recordId: result.recordId };
  } catch (error) {
    await removePhotoFiles(storage, keys, fetchImpl);
    throw error;
  }
}

/** 刪除儲存空間的檔案；失敗不影響使用者的操作（資料列已刪，檔案只是佔空間）。 */
export async function removePhotoFiles(storage: StorageConfig | null, keys: string[], fetchImpl: typeof fetch = fetch) {
  if (!storage) return;
  await Promise.all(keys.map((key) => deleteObject(storage, key, fetchImpl).catch(() => undefined)));
}

export function photoUrls(storage: StorageConfig, row: { storageKey: string; thumbKey: string }, now = new Date()) {
  return {
    url: signedObjectUrl(storage, row.storageKey, PHOTO_URL_SECONDS, now),
    thumbUrl: signedObjectUrl(storage, row.thumbKey, PHOTO_URL_SECONDS, now),
  };
}
