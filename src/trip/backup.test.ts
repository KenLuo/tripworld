import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { photos, places, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { exportTripBackup } from "./backup";
import {
  addBooking,
  addItem,
  addRecord,
  addTipSection,
  createTrip,
  deleteTrip,
  getTripView,
  restoreTripBackup,
  TripRuleError,
  upsertTripPlace,
} from "./core";

// 行程備份（里程碑三 T31）：匯出的 JSON 可以原樣匯入，資料不缺漏；座標不匯出。

describe.skipIf(!testDatabaseUrl)("行程備份", () => {
  let db: Db;
  let other: Db;
  let cleanup: () => Promise<void>;
  let cleanupOther: () => Promise<void>;
  let tripId: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    ({ db: other, cleanup: cleanupOther } = await createTestDatabase());
    await db.insert(users).values([
      { id: "b-owner", name: "爸爸", email: "b-owner@example.com" },
      { id: "b-editor", name: "媽媽", email: "b-editor@example.com" },
    ]);
    const [{ id: cityId }] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
    const [{ id: castleId }] = await db
      .insert(places)
      .values({ kind: "sight", name: "聖喬治城堡", cityPlaceId: cityId, provider: "google", providerPlaceId: "g-castle", geoLat: 38.71, geoLng: -9.13, geoFetchedAt: new Date() })
      .returning();
    tripId = await createTrip(db, "b-owner", { title: "葡萄牙", startDate: "2027-02-04", timezone: "Europe/Lisbon", segments: [{ cityPlaceId: cityId, nights: 3 }] });
    await db.insert(tripMembers).values({ tripId, userId: "b-editor", role: "editor" });
    const variantId = (await getTripView(db, tripId)).segments[0].days[0].variants[0].id;
    const bookingId = await addBooking(db, tripId, { kind: "flight", source: "parsed", airline: "長榮航空", flightNumber: "BR65", confirmationCode: "ABC123" });
    const itemId = await addItem(db, tripId, "b-owner", { variantId, kind: "sight", title: "聖喬治城堡", placeId: castleId, bookingId, source: "user" });
    const recordId = await addRecord(db, tripId, "b-editor", itemId, { status: "as_planned", note: "風很大" });
    await addTipSection(db, tripId, { title: "交通建議", items: [{ text: "搭 28 號電車" }] });
    await upsertTripPlace(db, tripId, { placeId: castleId, blurb: "眺望全城", source: "user" });
    await db.insert(photos).values({ tripId, itemId, recordId, uploaderId: "b-editor", storageKey: "k", thumbKey: "t", width: 10, height: 10, bytes: 100, takenAt: new Date("2027-02-04T10:00:00Z") });
  });
  afterAll(async () => {
    await cleanup();
    await cleanupOther();
  });

  /** 經過 JSON（下載成檔案）再讀回來。 */
  const asFile = async (database: Db, id: string) => JSON.parse(JSON.stringify(await exportTripBackup(database, id)));
  const withoutTime = (backup: Record<string, unknown>) => ({ ...backup, exportedAt: null });

  it("匯出內容完整，含訂位代號與旅途記錄；不含座標；不是本系統的檔案或行程已存在時拒絕匯入", async () => {
    const backup = await asFile(db, tripId);
    expect(backup).toMatchObject({ format: "tripworld-trip-backup", version: 1, trip: { title: "葡萄牙" } });
    expect(backup.members.map((m: { email: string }) => m.email).sort()).toEqual(["b-editor@example.com", "b-owner@example.com"]);
    expect(backup.bookings[0].confirmationCode).toBe("ABC123");
    expect(backup.itemRecords[0]).toMatchObject({ note: "風很大", recordedBy: "b-editor" });
    expect(backup.photos).toHaveLength(1);
    expect(backup.days).toHaveLength(4);
    const castle = backup.places.find((p: { name: string }) => p.name === "聖喬治城堡");
    expect(castle).toMatchObject({ providerPlaceId: "g-castle", geoLat: null, geoLng: null, geoFetchedAt: null });
    expect(backup.places.some((p: { kind: string }) => p.kind === "city")).toBe(true);
    expect(JSON.stringify(backup)).not.toContain("38.71");

    await expect(restoreTripBackup(db, backup)).rejects.toThrow("已存在");
    await expect(restoreTripBackup(db, { ...backup, format: "other" })).rejects.toThrow(TripRuleError);
    expect(await exportTripBackup(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("刪除後匯入，再匯出的內容與原本相同", async () => {
    const before = await asFile(db, tripId);
    await deleteTrip(db, tripId);
    expect(await restoreTripBackup(db, before)).toBe(tripId);
    expect(withoutTime(await asFile(db, tripId))).toEqual(withoutTime(before));
  });

  it("匯入到另一個資料庫：依信箱對應既有帳號，地點依地圖服務識別碼對應既有地點", async () => {
    const backup = await asFile(db, tripId);
    await other.insert(users).values({ id: "x-owner", name: "爸爸", email: "b-owner@example.com" });
    const [{ id: existingCastle }] = await other.insert(places).values({ kind: "sight", name: "城堡", provider: "google", providerPlaceId: "g-castle" }).returning();

    await restoreTripBackup(other, backup);
    const restored = await asFile(other, tripId);
    expect(restored.members.find((m: { email: string }) => m.email === "b-owner@example.com").userId).toBe("x-owner");
    expect(restored.members.find((m: { email: string }) => m.email === "b-editor@example.com").userId).toBe("b-editor");
    expect(restored.items[0].placeId).toBe(existingCastle);
    expect(restored.tripPlaces[0].placeId).toBe(existingCastle);
    expect(restored.itemRecords).toEqual(backup.itemRecords);
    expect(restored.bookings).toEqual(backup.bookings);
    const [owner] = await other.select().from(users).where(eq(users.id, "x-owner"));
    expect(owner.name).toBe("爸爸");
  });
});
