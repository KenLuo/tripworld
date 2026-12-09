import sharp from "sharp";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, assertCanRemovePhoto, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { itemRecords, photos, places, quotas, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, addRecord, createTrip, getTripView, removePhoto, removeRecord, setPlaceCover, StorageQuotaError, TripRuleError, upsertTripPlace } from "@/trip/core";
import { getTripPlaceCards, getTripRecords } from "@/trip/read";

import { compressPhoto, uploadTripPhoto, zonedLocalToUtc } from "./service";

// 旅途照片（里程碑三 T27）：重新壓縮、去除中繼資料、容量上限、照片與記錄的關係。
// 儲存服務以假的 fetch 代替。

const storage = { endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto", bucket: "trip", accessKeyId: "AKID", secretAccessKey: "SECRET" };

const phonePhoto = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#3a7" } })
    .jpeg({ quality: 90 })
    .withMetadata({ orientation: 6 })
    .withExif({
      IFD0: { Make: "Phone" },
      IFD2: { DateTimeOriginal: "2027:02:04 10:15:00" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "38/1 42/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "9/1 8/1 0/1" },
    })
    .toBuffer();

/** 假的儲存服務：記下上傳與刪除。 */
function fakeStorage() {
  const stored = new Map<string, number>();
  const deleted: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const key = new URL(url).pathname.replace("/trip/", "");
    if (init.method === "PUT") stored.set(key, (init.body as Buffer).byteLength);
    if (init.method === "DELETE") deleted.push(key);
    return new Response(null, { status: 200 });
  }) as unknown as typeof fetch;
  return { stored, deleted, fetchImpl };
}

describe("照片壓縮與時間", () => {
  it("轉正、縮成長邊 1600 的 WebP 與 480 的縮圖，不保留 EXIF 與 GPS", async () => {
    const { main, thumb, width, height } = await compressPhoto(await phonePhoto());
    // 方向 6 是轉 90 度：直式
    expect([width, height]).toEqual([1067, 1600]);
    const meta = await sharp(main).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(Math.max((await sharp(thumb).metadata()).width!, (await sharp(thumb).metadata()).height!)).toBe(480);
  });

  it("不是照片時拒絕", async () => {
    await expect(compressPhoto(new TextEncoder().encode("not an image"))).rejects.toThrow("無法讀取這張照片");
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    await expect(compressPhoto(svg)).rejects.toThrow("只支援 JPG、PNG、WebP 照片");
  });

  it("拍攝的當地時間依行程時區換成時刻", () => {
    expect(zonedLocalToUtc("2027-02-04T10:15:00", "Europe/Lisbon")?.toISOString()).toBe("2027-02-04T10:15:00.000Z");
    expect(zonedLocalToUtc("2027-02-04T10:15:00", "Asia/Taipei")?.toISOString()).toBe("2027-02-04T02:15:00.000Z");
    expect(zonedLocalToUtc("2027-07-01T12:00:00", "Europe/Lisbon")?.toISOString()).toBe("2027-07-01T11:00:00.000Z");
    expect(zonedLocalToUtc("2027:02:04 10:15:00", "Europe/Lisbon")).toBeUndefined();
  });
});

describe.skipIf(!testDatabaseUrl)("照片上傳", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let cityId: string;
  const owner: Actor = { kind: "user", userId: "p-owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "p-editor", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "p-owner", name: "爸爸", email: "p-owner@example.com" },
      { id: "p-editor", name: "媽媽", email: "p-editor@example.com" },
    ]);
    [{ id: cityId }] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
  });
  afterAll(async () => cleanup());

  async function setup() {
    const tripId = await createTrip(db, "p-owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: cityId, nights: 2 }],
    });
    await db.insert(tripMembers).values({ tripId, userId: "p-editor", role: "editor" });
    const view = await getTripView(db, tripId);
    const itemId = await addItem(db, tripId, "p-owner", { variantId: view.segments[0].days[0].variants[0].id, kind: "sight", title: "貝倫塔", source: "user" });
    return { tripId, itemId };
  }
  const upload = async (tripId: string, actorId: string, itemId: string, fake: ReturnType<typeof fakeStorage>, recordId?: string) =>
    uploadTripPhoto(db, storage, { tripId, timezone: "Europe/Lisbon", actorId, itemId, recordId, data: await phonePhoto(), takenLocal: "2027-02-04T10:15:00" }, fake.fetchImpl);

  it("同一批照片放在同一筆記錄；存大圖與縮圖兩個檔，記下拍攝時間與容量；讀取時附簽章網址", async () => {
    const { tripId, itemId } = await setup();
    const fake = fakeStorage();
    const first = await upload(tripId, "p-editor", itemId, fake);
    const second = await upload(tripId, "p-editor", itemId, fake, first.recordId);
    expect(second.recordId).toBe(first.recordId);
    expect([...fake.stored.keys()].every((k) => k.startsWith(`photos/${tripId}/`))).toBe(true);
    expect(fake.stored.size).toBe(4);

    const rows = await db.select().from(photos).where(eq(photos.tripId, tripId));
    expect(rows).toHaveLength(2);
    expect(rows[0].takenAt?.toISOString()).toBe("2027-02-04T10:15:00.000Z");
    expect(rows[0].bytes).toBe(fake.stored.get(rows[0].storageKey)! + fake.stored.get(rows[0].thumbKey)!);

    const [record] = (await getTripRecords(db, editor, tripId, storage))!;
    expect(record.status).toBeNull();
    expect(record.photos).toHaveLength(2);
    expect(record.photos[0].thumbUrl).toMatch(/^https:\/\/acct\.r2\.cloudflarestorage\.com\/trip\/photos\/.+-thumb\.webp\?X-Amz-Algorithm=/);
    expect(record.photos[0].canDelete).toBe(true);
    // 沒有設定儲存空間時不列照片
    expect((await getTripRecords(db, editor, tripId, null))![0].photos).toEqual([]);
  });

  it("只能加到自己在同一個項目的記錄；失敗時刪掉剛存的檔案", async () => {
    const { tripId, itemId } = await setup();
    const fake = fakeStorage();
    const ownerRecord = await addRecord(db, tripId, "p-owner", itemId, { note: "爸爸的記錄" });
    await expect(upload(tripId, "p-editor", itemId, fake, ownerRecord)).rejects.toThrow("只能把照片加到自己在這個項目的記錄");
    expect(fake.deleted.sort()).toEqual([...fake.stored.keys()].sort());
  });

  it("超過容量上限時拒絕並刪掉剛存的檔案", async () => {
    const { tripId, itemId } = await setup();
    const fake = fakeStorage();
    await db.insert(quotas).values({ scope: "trip_storage", limit: 0 }).onConflictDoUpdate({ target: quotas.scope, set: { limit: 0 } });
    try {
      await expect(upload(tripId, "p-owner", itemId, fake)).rejects.toThrow(StorageQuotaError);
      // 粗估就擋下，沒有壓縮與上傳
      expect(fake.stored.size).toBe(0);
    } finally {
      await db.delete(quotas).where(eq(quotas.scope, "trip_storage"));
    }
  });

  it("刪掉最後一張照片時，只有照片的記錄一併刪除；有短文的記錄保留；刪除記錄連照片一起刪", async () => {
    const { tripId, itemId } = await setup();
    const fake = fakeStorage();
    const photoOnly = await upload(tripId, "p-editor", itemId, fake);
    const keys = await removePhoto(db, tripId, photoOnly.photoId);
    expect(keys).toHaveLength(2);
    expect(await db.select().from(itemRecords).where(eq(itemRecords.id, photoOnly.recordId))).toHaveLength(0);

    const withNote = await addRecord(db, tripId, "p-editor", itemId, { note: "很美" });
    const added = await upload(tripId, "p-editor", itemId, fake, withNote);
    await removePhoto(db, tripId, added.photoId);
    expect(await db.select().from(itemRecords).where(eq(itemRecords.id, withNote))).toHaveLength(1);

    const again = await upload(tripId, "p-editor", itemId, fake, withNote);
    const removedKeys = await removeRecord(db, tripId, withNote);
    expect(removedKeys).toHaveLength(2);
    expect(await db.select().from(photos).where(eq(photos.id, again.photoId))).toHaveLength(0);
    await expect(removePhoto(db, tripId, again.photoId)).rejects.toThrow(TripRuleError);
  });

  it("刪照片的權限：上傳的本人或擁有者", async () => {
    const { tripId, itemId } = await setup();
    const fake = fakeStorage();
    const byEditor = await upload(tripId, "p-editor", itemId, fake);
    const byOwner = await upload(tripId, "p-owner", itemId, fake);
    await expect(assertCanRemovePhoto(db, editor, tripId, byEditor.photoId)).resolves.toBeUndefined();
    await expect(assertCanRemovePhoto(db, owner, tripId, byEditor.photoId)).resolves.toBeUndefined();
    await expect(assertCanRemovePhoto(db, editor, tripId, byOwner.photoId)).rejects.toThrow(PermissionError);
    const guest: Actor = { kind: "guest", tripId, revealFields: [] };
    await expect(assertCanRemovePhoto(db, guest, tripId, byEditor.photoId)).rejects.toThrow(PermissionError);
  });
});

describe.skipIf(!testDatabaseUrl)("離線重送照片（T28）", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  let itemId: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "o-owner", name: "爸爸", email: "o-owner@example.com" },
      { id: "o-editor", name: "媽媽", email: "o-editor@example.com" },
    ]);
    const [{ id: cityId }] = await db.insert(places).values({ kind: "city", name: "波爾圖" }).returning();
    tripId = await createTrip(db, "o-owner", { title: "葡萄牙", startDate: "2027-02-04", timezone: "Europe/Lisbon", segments: [{ cityPlaceId: cityId, nights: 1 }] });
    await db.insert(tripMembers).values({ tripId, userId: "o-editor", role: "editor" });
    const view = await getTripView(db, tripId);
    itemId = await addItem(db, tripId, "o-owner", { variantId: view.segments[0].days[0].variants[0].id, kind: "sight", title: "路易一世鐵橋", source: "user" });
  });
  afterAll(async () => cleanup());

  const upload = async (actorId: string, photoId: string, recordId: string, fake: ReturnType<typeof fakeStorage>) =>
    uploadTripPhoto(db, storage, { tripId, timezone: "Europe/Lisbon", actorId, itemId, photoId, recordId, data: await phonePhoto() }, fake.fetchImpl);

  it("手機端約定的記錄識別碼還不存在時以它建立；同一批照片放進同一筆", async () => {
    const fake = fakeStorage();
    const recordId = crypto.randomUUID();
    const first = await upload("o-editor", crypto.randomUUID(), recordId, fake);
    const second = await upload("o-editor", crypto.randomUUID(), recordId, fake);
    expect(first.recordId).toBe(recordId);
    expect(second.recordId).toBe(recordId);
    expect(await db.select().from(photos).where(eq(photos.recordId, recordId))).toHaveLength(2);
  });

  it("同一張照片重送不重複，也不再存檔", async () => {
    const fake = fakeStorage();
    const photoId = crypto.randomUUID();
    const recordId = crypto.randomUUID();
    const first = await upload("o-editor", photoId, recordId, fake);
    const stored = fake.stored.size;
    const again = await upload("o-editor", photoId, recordId, fake);
    expect(again).toEqual(first);
    expect(first.photoId).toBe(photoId);
    expect(fake.stored.size).toBe(stored);
    expect(await db.select().from(photos).where(eq(photos.id, photoId))).toHaveLength(1);
  });

  it("別人用過的照片或記錄識別碼不能拿來用", async () => {
    const fake = fakeStorage();
    const photoId = crypto.randomUUID();
    const recordId = crypto.randomUUID();
    await upload("o-editor", photoId, recordId, fake);
    await expect(upload("o-owner", photoId, crypto.randomUUID(), fake)).rejects.toThrow("照片識別碼重複");
    await expect(upload("o-owner", crypto.randomUUID(), recordId, fake)).rejects.toThrow("只能把照片加到自己在這個項目的記錄");
  });
});

describe.skipIf(!testDatabaseUrl)("計畫與實際（T29）：訪客依分享設定、景點卡改用自己的照片", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  let itemId: string;
  let sightId: string;
  let otherSightId: string;
  const owner: Actor = { kind: "user", userId: "j-owner", isAdmin: false };
  const guestWith = (revealFields: ("recordNotes" | "photos" | "memberNames")[]): Actor => ({ kind: "guest", tripId, revealFields });

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values({ id: "j-owner", name: "爸爸", email: "j-owner@example.com" });
    const [{ id: cityId }] = await db.insert(places).values({ kind: "city", name: "辛特拉" }).returning();
    [{ id: sightId }, { id: otherSightId }] = await db
      .insert(places)
      .values([
        { kind: "sight", name: "佩納宮" },
        { kind: "sight", name: "雷加萊拉宮" },
      ])
      .returning();
    tripId = await createTrip(db, "j-owner", { title: "葡萄牙", startDate: "2027-02-04", timezone: "Europe/Lisbon", segments: [{ cityPlaceId: cityId, nights: 1 }] });
    const view = await getTripView(db, tripId);
    const variantId = view.segments[0].days[0].variants[0].id;
    itemId = await addItem(db, tripId, "j-owner", { variantId, kind: "sight", title: "佩納宮", placeId: sightId, source: "user" });
    await addItem(db, tripId, "j-owner", { variantId, kind: "sight", title: "雷加萊拉宮", placeId: otherSightId, source: "user" });
  });
  afterAll(async () => cleanup());

  it("訪客預設看不到記錄；開放短文時看得到狀態與短文但沒有照片；只開放照片時只列有照片的記錄；姓名另依成員姓名", async () => {
    const fake = fakeStorage();
    await addRecord(db, tripId, "j-owner", itemId, { status: "changed", note: "排隊很久" });
    await uploadTripPhoto(db, storage, { tripId, timezone: "Europe/Lisbon", actorId: "j-owner", itemId, data: await phonePhoto() }, fake.fetchImpl);

    expect(await getTripRecords(db, guestWith([]), tripId, storage)).toEqual([]);

    const notesOnly = (await getTripRecords(db, guestWith(["recordNotes"]), tripId, storage))!;
    expect(notesOnly.map((r) => [r.status, r.note, r.photos.length, r.recorderName, r.recordedBy])).toEqual([
      ["changed", "排隊很久", 0, "同行成員", null],
      [null, null, 0, "同行成員", null],
    ]);

    const photosOnly = (await getTripRecords(db, guestWith(["photos", "memberNames"]), tripId, storage))!;
    expect(photosOnly.map((r) => [r.status, r.note, r.photos.length, r.recorderName])).toEqual([[null, null, 1, "爸爸"]]);
    expect(photosOnly[0].photos[0].canDelete).toBe(false);
  });

  it("景點卡可改用在這個地點拍的照片；別處的照片不行；刪掉照片時改回示意圖；訪客要開放照片才看得到", async () => {
    const fake = fakeStorage();
    await upsertTripPlace(db, tripId, { placeId: sightId, blurb: "山頂的彩色宮殿", source: "user" });
    const { photoId } = await uploadTripPhoto(db, storage, { tripId, timezone: "Europe/Lisbon", actorId: "j-owner", itemId, data: await phonePhoto() }, fake.fetchImpl);

    const before = (await getTripPlaceCards(db, owner, tripId, storage))!.places.find((p) => p.placeId === sightId)!;
    expect(before.cover).toBeNull();
    expect(before.photoChoices.map((p) => p.id)).toContain(photoId);

    await expect(setPlaceCover(db, tripId, otherSightId, photoId)).rejects.toThrow("只能用在這個地點拍的照片");
    await setPlaceCover(db, tripId, sightId, photoId);
    const after = (await getTripPlaceCards(db, owner, tripId, storage))!.places.find((p) => p.placeId === sightId)!;
    expect(after.cover?.id).toBe(photoId);
    expect(after.cover?.thumbUrl).toMatch(/-thumb\.webp\?X-Amz-/);
    expect(after.card?.blurb).toBe("山頂的彩色宮殿");

    const hidden = (await getTripPlaceCards(db, guestWith([]), tripId, storage))!.places.find((p) => p.placeId === sightId)!;
    expect(hidden.cover).toBeNull();
    expect(hidden.photoChoices).toEqual([]);
    const shown = (await getTripPlaceCards(db, guestWith(["photos"]), tripId, storage))!.places.find((p) => p.placeId === sightId)!;
    expect(shown.cover?.id).toBe(photoId);
    expect(shown.photoChoices).toEqual([]);

    // 沒寫景點卡的地點也能設封面，但不會因此多出一張空的景點卡
    const { photoId: other } = await uploadTripPhoto(
      db,
      storage,
      { tripId, timezone: "Europe/Lisbon", actorId: "j-owner", itemId: (await getTripView(db, tripId)).segments[0].days[0].variants[0].items[1].id, data: await phonePhoto() },
      fake.fetchImpl,
    );
    await setPlaceCover(db, tripId, otherSightId, other);
    const bare = (await getTripPlaceCards(db, owner, tripId, storage))!.places.find((p) => p.placeId === otherSightId)!;
    expect(bare.cover?.id).toBe(other);
    expect(bare.card).toBeNull();

    await removePhoto(db, tripId, photoId);
    expect((await getTripPlaceCards(db, owner, tripId, storage))!.places.find((p) => p.placeId === sightId)!.cover).toBeNull();
  });
});
