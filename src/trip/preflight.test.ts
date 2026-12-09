import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { places, users } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { PlacesProviderError } from "@/places/provider";
import { earliestGeoRefresh, geoCovers, refreshTripGeo } from "@/places/service";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { setQuota } from "@/usage/quotas";

import { tripPlaceIds } from "./backup";
import { addItem, createTrip, getTripView } from "./core";
import { getPreflight, tripEndsAt } from "./preflight";

// 出發前檢查（里程碑三 T31）：座標要撐到回家那天；服務檢查只看設定，不呼叫外部服務。

describe("座標能不能撐到回家", () => {
  const until = tripEndsAt("2027-03-01");
  it("回家那天是台灣時間的結束；最早在回家前 30 天更新", () => {
    expect(until.toISOString()).toBe("2027-03-01T15:59:59.000Z");
    expect(earliestGeoRefresh(until).toISOString()).toBe("2027-01-30T15:59:59.000Z");
  });
  it("沒有座標、或 30 天內會被清除的，都要重新取得", () => {
    expect(geoCovers(null, until)).toBe(false);
    expect(geoCovers(new Date("2027-01-29T00:00:00Z"), until)).toBe(false);
    expect(geoCovers(new Date("2027-02-01T00:00:00Z"), until)).toBe(true);
  });
});

describe.skipIf(!testDatabaseUrl)("出發前檢查", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  const ids: Record<string, string> = {};
  const lookups: string[] = [];
  const provider: PlacesProvider = {
    name: "google",
    async searchText() {
      return [];
    },
    async getLocation(id) {
      lookups.push(id);
      if (id === "g-gone") return null;
      if (id === "g-broken") throw new PlacesProviderError("地點服務暫時無法使用（503）");
      return { lat: 38.7, lng: -9.1 };
    },
  };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values({ id: "p-owner", name: "爸爸", email: "p-owner@example.com" });
    const fresh = new Date("2027-02-01T00:00:00Z");
    const old = new Date("2027-01-10T00:00:00Z");
    const rows = await db
      .insert(places)
      .values([
        { kind: "city", name: "里斯本", provider: "google", providerPlaceId: "g-city", geoLat: 1, geoLng: 1, geoFetchedAt: fresh },
        { kind: "sight", name: "城堡", provider: "google", providerPlaceId: "g-castle", geoLat: 1, geoLng: 1, geoFetchedAt: old },
        { kind: "sight", name: "貝倫塔", provider: "google", providerPlaceId: "g-tower" },
        { kind: "sight", name: "已關閉的店", provider: "google", providerPlaceId: "g-gone" },
        { kind: "sight", name: "查詢失敗", provider: "google", providerPlaceId: "g-broken" },
        { kind: "sight", name: "家人推薦的小店" },
        { kind: "sight", name: "別的行程的地點", provider: "google", providerPlaceId: "g-other" },
      ])
      .returning();
    for (const row of rows) ids[row.name] = row.id;
    tripId = await createTrip(db, "p-owner", { title: "葡萄牙", startDate: "2027-02-04", timezone: "Europe/Lisbon", segments: [{ cityPlaceId: ids["里斯本"], nights: 25 }] });
    const variantId = (await getTripView(db, tripId)).segments[0].days[0].variants[0].id;
    await addItem(db, tripId, "p-owner", { variantId, kind: "sight", title: "城堡", placeId: ids["城堡"], source: "user" });
    await addItem(db, tripId, "p-owner", { variantId, kind: "sight", title: "擇一", choicePlaceIds: [ids["貝倫塔"], ids["已關閉的店"]], source: "user" });
    await addItem(db, tripId, "p-owner", { variantId, kind: "sight", title: "查詢失敗", placeId: ids["查詢失敗"], source: "user" });
    await addItem(db, tripId, "p-owner", { variantId, kind: "meal", title: "小店", placeId: ids["家人推薦的小店"], source: "user" });
  });
  afterAll(async () => cleanup());

  it("列出這趟行程用到的地點，含城市與擇一選項，不含別的行程的", async () => {
    const list = await tripPlaceIds(db, tripId);
    expect(list.sort()).toEqual(Object.entries(ids).filter(([name]) => name !== "別的行程的地點").map(([, id]) => id).sort());
  });

  it("太早時提醒；服務檢查只看設定", async () => {
    const preflight = (await getPreflight(db, tripId, new Date("2027-01-15T00:00:00Z"), { ANTHROPIC_API_KEY: "x" } as unknown as NodeJS.ProcessEnv))!;
    expect(preflight.dates).toMatchObject({ departDate: "2027-02-04", homeDate: "2027-03-01" });
    expect(preflight.geo).toMatchObject({ verified: 5, unverified: 1, stale: 4, tooEarly: true });
    const configured = Object.fromEntries(preflight.services.map((s) => [s.key, s.configured]));
    expect(configured).toEqual({ claude: true, places: false, weather: true, storage: false, illustrations: false, cron: false });
  });

  it("只重新取得撐不到回家的座標；查不到、查詢失敗的略過；達上限時停下", async () => {
    const until = tripEndsAt("2027-03-01");
    const now = () => new Date("2027-02-02T00:00:00Z");
    const placeIds = await tripPlaceIds(db, tripId);

    await setQuota(db, { kind: "user", userId: "admin", isAdmin: true }, "trip_places", 1);
    const limited = await refreshTripGeo(db, { provider, now }, { tripId, userId: "p-owner", placeIds, until });
    expect(limited.refreshed + limited.failed).toBe(1);
    expect(limited.quotaLimit).toBe(1);

    await setQuota(db, { kind: "user", userId: "admin", isAdmin: true }, "trip_places", null);
    lookups.length = 0;
    const result = await refreshTripGeo(db, { provider, now }, { tripId, userId: "p-owner", placeIds, until });
    // 第一次已更新（或查不到）的那一個：查不到的下次仍會再查，所以第二次查 3 或 4 個
    expect(result.quotaLimit).toBeNull();
    expect(result.refreshed + limited.refreshed).toBe(2);
    expect(lookups).not.toContain("g-city");

    const [castle] = await db.select().from(places).where(eq(places.id, ids["城堡"]));
    expect(castle.geoFetchedAt).toEqual(now());
    const [city] = await db.select().from(places).where(eq(places.id, ids["里斯本"]));
    expect(city.geoFetchedAt).toEqual(new Date("2027-02-01T00:00:00Z"));
    const preflight = (await getPreflight(db, tripId, now(), {} as NodeJS.ProcessEnv))!;
    expect(preflight.geo).toMatchObject({ stale: 2, tooEarly: false });
  });
});
