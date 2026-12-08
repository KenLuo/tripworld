import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { places, quotas, trips, usageEvents, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { type LatLng, type PlacesProvider, PlacesProviderError } from "./provider";
import { purgeExpiredGeo, resolvePlace, timezoneAt, tripPlacesUsage } from "./service";

// 地圖服務以替身代替：記錄每次呼叫，回傳固定結果。
function fakeProvider(directory: Record<string, { id: string; at: LatLng }>) {
  const calls = { search: [] as { query: string; bias?: LatLng; radius?: number }[], location: [] as string[] };
  let failing = false;
  const provider: PlacesProvider = {
    name: "google",
    async searchText(query, options) {
      calls.search.push({ query, bias: options?.bias, ...(options?.radius ? { radius: options.radius } : {}) });
      if (failing) throw new PlacesProviderError("地點服務暫時無法使用（503）");
      const hit = Object.entries(directory).find(([key]) => query.includes(key.toLowerCase()));
      return hit ? [hit[1].id] : [];
    },
    async getLocation(id) {
      calls.location.push(id);
      return Object.values(directory).find((p) => p.id === id)?.at ?? null;
    },
  };
  return { provider, calls, fail: (value: boolean) => (failing = value) };
}

const directory = {
  "嚴島神社": { id: "g-itsukushima", at: { lat: 34.2959, lng: 132.3198 } },
  "itsukushima": { id: "g-itsukushima", at: { lat: 34.2959, lng: 132.3198 } },
  "belém": { id: "g-belem", at: { lat: 38.6916, lng: -9.2160 } },
  "jerónimos": { id: "g-jeronimos", at: { lat: 38.6979, lng: -9.2068 } },
  "chain shop": { id: "g-chain", at: { lat: 38.697, lng: -9.206 } },
};

describe.skipIf(!testDatabaseUrl)("地點服務", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  let fake: ReturnType<typeof fakeProvider>;
  const base = () => ({ kind: "sight" as const, tripId, userId: "u1" });

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values({ id: "u1", name: "擁有者", email: "u1@example.com" });
    const [trip] = await db
      .insert(trips)
      .values({ title: "廣島", startDate: "2026-06-04", totalNights: 5, timezone: "Asia/Tokyo" })
      .returning();
    tripId = trip.id;
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    fake = fakeProvider(directory);
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  it("同一地點查兩次只呼叫外部服務一次；名稱用使用者寫的", async () => {
    const first = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "嚴島神社" });
    const second = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: " 嚴島神社 " });
    expect(second.placeId).toBe(first.placeId);
    expect(first).toMatchObject({ verified: true, location: { lat: 34.2959, lng: 132.3198 } });
    expect(fake.calls.search).toHaveLength(1);
    expect(fake.calls.location).toHaveLength(1);
    expect(await tripPlacesUsage(db, tripId)).toBe(2);
    const [row] = await db.select().from(places).where(eq(places.id, first.placeId));
    expect(row).toMatchObject({ name: "嚴島神社", providerPlaceId: "g-itsukushima", verification: "verified" });
  });

  it("不同寫法對到同一地點時，沿用既有地點，不再查座標", async () => {
    const zh = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "嚴島神社" });
    const en = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "Itsukushima Shrine" });
    expect(en.placeId).toBe(zh.placeId);
    expect(fake.calls.search).toHaveLength(1);
    expect(fake.calls.location).toHaveLength(0);
  });

  it("查不到時建為未驗證並記下結果，再查一次不呼叫外部服務", async () => {
    const miss = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "巷口的無名小吃" });
    expect(miss).toMatchObject({ verified: false, notice: expect.stringContaining("找不到") });
    const again = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "巷口的無名小吃" });
    expect(again.placeId).toBe(miss.placeId);
    expect(fake.calls.search).toHaveLength(1);
  });

  it("達到行程查詢上限時不呼叫外部服務，建為未驗證並說明原因", async () => {
    await db.insert(quotas).values({ scope: "trip_places", limit: 2 });
    await db.insert(usageEvents).values({ userId: "u1", tripId, kind: "places", units: 2 });
    const result = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "Belém tower" });
    expect(result).toMatchObject({ verified: false, notice: expect.stringContaining("已達上限（2 次）") });
    expect(fake.calls.search).toHaveLength(0);
    expect(await tripPlacesUsage(db, tripId)).toBe(2);
  });

  it("連結裡有地點識別碼時直接使用，不做文字搜尋；地點頁連結會以座標為搜尋偏好", async () => {
    const byId = await resolvePlace(
      db,
      { provider: fake.provider },
      { ...base(), input: "https://www.google.com/maps/search/?api=1&query=Belem&query_place_id=g-belem" },
    );
    expect(byId.verified).toBe(true);
    expect(fake.calls.search).toHaveLength(0);

    await resolvePlace(
      db,
      { provider: fake.provider },
      { ...base(), input: "https://www.google.com/maps/place/Bel%C3%A9m+Tower/@38.69,-9.21,17z" },
    );
    expect(fake.calls.search).toEqual([{ query: "belém tower", bias: { lat: 38.69, lng: -9.21 }, radius: 300 }]);
  });

  it("連鎖店：同名但連結座標不同時，各自在座標附近查詢，不共用快取", async () => {
    const link = (at: string) => `https://www.google.com/maps/place/Chain+Shop/@${at},17z`;
    await resolvePlace(db, { provider: fake.provider }, { ...base(), input: link("38.697,-9.206") });
    await resolvePlace(db, { provider: fake.provider }, { ...base(), input: link("38.710,-9.140") });
    await resolvePlace(db, { provider: fake.provider }, { ...base(), input: link("38.697,-9.206") });
    expect(fake.calls.search.map((c) => c.bias)).toEqual([
      { lat: 38.697, lng: -9.206 },
      { lat: 38.71, lng: -9.14 },
    ]);
  });

  it("短網址先展開再解析", async () => {
    const expand = async () => "https://www.google.com/maps/search/?api=1&query=x&query_place_id=g-belem";
    const result = await resolvePlace(
      db,
      { provider: fake.provider, expandShortLink: expand },
      { ...base(), input: "https://maps.app.goo.gl/abc" },
    );
    expect(result.verified).toBe(true);
    expect(fake.calls.search).toHaveLength(0);
  });

  it("外部服務失敗或沒有設定時，建為未驗證，不擋住使用者", async () => {
    fake.fail(true);
    const failed = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "Pena Palace" });
    expect(failed).toMatchObject({ verified: false, notice: expect.stringContaining("暫時無法使用") });
    const none = await resolvePlace(db, { provider: null }, { ...base(), input: "Quinta da Regaleira" });
    expect(none).toMatchObject({ verified: false, notice: expect.stringContaining("尚未設定") });
  });

  it("座標逾 30 天會被清除；之後再查會重新取得座標", async () => {
    const day = 24 * 60 * 60 * 1000;
    const t0 = new Date("2026-12-01T00:00:00Z");
    const first = await resolvePlace(db, { provider: fake.provider, now: () => t0 }, { ...base(), input: "Jerónimos" });
    expect(await purgeExpiredGeo(db, new Date(t0.getTime() + 29 * day))).toBe(0);
    expect(await purgeExpiredGeo(db, new Date(t0.getTime() + 31 * day))).toBeGreaterThanOrEqual(1);
    const [cleared] = await db.select().from(places).where(eq(places.id, first.placeId));
    expect(cleared).toMatchObject({ geoLat: null, geoLng: null, geoFetchedAt: null, providerPlaceId: "g-jeronimos" });

    const later = await resolvePlace(db, { provider: fake.provider }, { ...base(), input: "Jerónimos" });
    expect(later.placeId).toBe(first.placeId);
    expect(fake.calls.location).toHaveLength(2);
  });

  it("依座標判斷時區", () => {
    expect(timezoneAt({ lat: 38.72, lng: -9.14 })).toBe("Europe/Lisbon");
    expect(timezoneAt({ lat: 37.97, lng: 23.72 })).toBe("Europe/Athens");
  });
});
