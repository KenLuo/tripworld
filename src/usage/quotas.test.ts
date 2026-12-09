import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { assertSearchQuota, chargeAi, SearchQuotaError } from "@/ai/quota";
import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, photos, places, usageEvents, users, weatherUsage } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { createTrip } from "@/trip/core";
import type { WeatherProvider } from "@/weather/provider";
import { refreshTripWeather } from "@/weather/service";

import { listQuotas, QUOTA_DEFAULTS, quotaLimit, setQuota } from "./quotas";
import { getUsageReport, startOfTaipeiMonth } from "./report";

// 用量上限與管理頁（里程碑三 T30）。

describe("台灣時間的本月起點", () => {
  it("每月 1 日 00:00（台灣時間）", () => {
    expect(startOfTaipeiMonth(new Date("2027-02-14T03:00:00Z")).toISOString()).toBe("2027-01-31T16:00:00.000Z");
    // 台灣已是 3 月 1 日
    expect(startOfTaipeiMonth(new Date("2027-02-28T17:00:00Z")).toISOString()).toBe("2027-02-28T16:00:00.000Z");
  });
});

describe.skipIf(!testDatabaseUrl)("用量上限", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  const admin: Actor = { kind: "user", userId: "u-admin", isAdmin: true };
  const member: Actor = { kind: "user", userId: "u-member", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "u-admin", name: "管理者", email: "u-admin@example.com" },
      { id: "u-member", name: "家人", email: "u-member@example.com" },
    ]);
    const [{ id: cityId }] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
    tripId = await createTrip(db, "u-member", { title: "葡萄牙", startDate: "2027-02-04", timezone: "Europe/Lisbon", segments: [{ cityPlaceId: cityId, nights: 3 }] });
  });
  afterAll(async () => cleanup());

  it("沒有設定時用預設值；管理者調整後立即生效，可改回預設；非管理者不能改；數值要在範圍內", async () => {
    expect((await listQuotas(db)).every((q) => q.isDefault && q.limit === QUOTA_DEFAULTS[q.scope])).toBe(true);
    await expect(setQuota(db, member, "user_daily_ai", 5)).rejects.toThrow(PermissionError);
    await expect(setQuota(db, { kind: "anonymous" }, "user_daily_ai", 5)).rejects.toThrow(PermissionError);
    await expect(setQuota(db, admin, "user_daily_ai", -1)).rejects.toThrow("請填 0 到 1000 的整數");
    await expect(setQuota(db, admin, "trip_storage", 1.5)).rejects.toThrow("MB");

    await setQuota(db, admin, "user_daily_ai", 2);
    expect(await quotaLimit(db, "user_daily_ai")).toBe(2);
    const row = (await listQuotas(db)).find((q) => q.scope === "user_daily_ai")!;
    expect(row).toMatchObject({ limit: 2, isDefault: false, defaultLimit: 50, label: "每人每天 AI 次數" });

    // 每日 AI 次數：下一次檢查就用新的上限
    const now = new Date("2027-02-04T03:00:00Z");
    await chargeAi(db, "u-member", tripId, now);
    await chargeAi(db, "u-member", tripId, now);
    await expect(chargeAi(db, "u-member", tripId, now)).rejects.toThrow("今天的 AI 使用次數已達上限（2 次）");
    await setQuota(db, admin, "user_daily_ai", null);
    expect(await quotaLimit(db, "user_daily_ai")).toBe(50);
    await expect(chargeAi(db, "u-member", tripId, now)).resolves.toBeUndefined();
  });

  it("每趟網路搜尋次數達上限時擋下並說明原因", async () => {
    await setQuota(db, admin, "trip_search", 10);
    await expect(assertSearchQuota(db, tripId)).resolves.toBeUndefined();
    await db.insert(aiCalls).values({ userId: "u-member", tripId, feature: "cards", model: "m", inputTokens: 1, outputTokens: 1, webSearches: 10, costUsd: 0.1 });
    const error = await assertSearchQuota(db, tripId).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SearchQuotaError);
    expect((error as Error).message).toBe("這趟行程的網路搜尋次數已達上限（10 次），請管理者在用量管理頁調整。");
    await setQuota(db, admin, "trip_search", null);
    await expect(assertSearchQuota(db, tripId)).resolves.toBeUndefined();
  });

  it("每趟每天天氣查詢次數由上限表設定", async () => {
    await setQuota(db, admin, "trip_daily_weather", 1);
    let called = 0;
    const provider: WeatherProvider = {
      name: "測試天氣",
      async locate() {
        called += 1;
        return { latitude: 38.7, longitude: -9.1 };
      },
      async forecast() {
        called += 1;
        return [];
      },
    };
    // 一個城市要兩次呼叫（地名與預報），上限 1 次時不呼叫
    const result = await refreshTripWeather(db, tripId, { provider, now: new Date("2027-02-03T12:00:00Z") });
    expect(result.reason).toBe("這趟行程今天查詢天氣的次數已達上限（1 次），明天再試");
    expect(called).toBe(0);
    await setQuota(db, admin, "trip_daily_weather", null);
  });

  it("用量報表：每人今天與本月的 AI 次數與費用、每趟的用量，與 usage_event、ai_call 一致；只有管理者", async () => {
    const now = new Date("2027-03-10T04:00:00Z");
    await db.insert(usageEvents).values([
      { userId: "u-admin", tripId, kind: "ai", units: 1, at: new Date("2027-03-10T01:00:00Z") },
      { userId: "u-admin", tripId, kind: "ai", units: 1, at: new Date("2027-03-02T01:00:00Z") },
      // 上個月（台灣時間 2 月 28 日）不算本月
      { userId: "u-admin", tripId, kind: "ai", units: 1, at: new Date("2027-02-28T15:00:00Z") },
      { userId: "u-admin", tripId, kind: "places", units: 3 },
      { userId: "u-admin", tripId, kind: "image", units: 2 },
    ]);
    await db.insert(aiCalls).values([
      { userId: "u-admin", tripId, feature: "daily", model: "m", inputTokens: 1, outputTokens: 1, webSearches: 2, costUsd: 0.25, at: new Date("2027-03-10T01:00:00Z") },
      { userId: "u-admin", tripId, feature: "daily", model: "m", inputTokens: 1, outputTokens: 1, costUsd: 1, at: new Date("2027-02-20T01:00:00Z") },
    ]);
    await db.insert(weatherUsage).values({ tripId, usedOn: "2027-03-10", calls: 4 });
    await db.insert(photos).values({ tripId, storageKey: "a", thumbKey: "b", width: 1, height: 1, bytes: 1024 * 1024 * 3 });

    await expect(getUsageReport(db, member, now)).rejects.toThrow(PermissionError);
    const report = await getUsageReport(db, admin, now);
    const adminRow = report.users.find((u) => u.id === "u-admin")!;
    expect(adminRow).toMatchObject({ aiToday: 1, aiMonth: 2, costMonthUsd: 0.25 });
    expect(report.totals.costMonthUsd).toBeCloseTo(0.25);
    const trip = report.trips.find((t) => t.id === tripId)!;
    expect(trip).toMatchObject({ title: "葡萄牙", ownerName: "家人", places: 3, images: 2, weatherToday: 4, photos: 1, photoMb: 3 });
    // 前面的測試也記了一筆 10 次搜尋、0.1 美元
    expect(trip.aiCalls).toBe(3);
    expect(trip.searches).toBe(12);
    expect(trip.aiCostUsd).toBeCloseTo(1.35);
    expect(report.quotas).toHaveLength(6);
  });
});
