import { and, eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { bookings, tripMembers, trips, users } from "@/db/schema";
import { loadMissingSeedsFor } from "@/seed/load";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { addEditor } from "./core";
import { listTripSummaries } from "./read";
import { initialDayDate, todayIn } from "./today";
import { getTravelView } from "./travel-view";

describe("閱覽頁的日期", () => {
  it("今天依行程的時區計算；旅途中從今天開始，其他時候從第一天", () => {
    const now = new Date("2027-02-03T17:00:00Z");
    expect(todayIn("Asia/Taipei", now)).toBe("2027-02-04");
    expect(todayIn("Europe/Lisbon", now)).toBe("2027-02-03");
    const dates = ["2027-02-04", "2027-02-05", "2027-02-06"];
    expect(initialDayDate(dates, "2027-02-05")).toBe("2027-02-05");
    expect(initialDayDate(dates, "2027-01-20")).toBe("2027-02-04");
    expect(initialDayDate([], "2027-01-20")).toBeNull();
  });

  it("網址指定的日子：旅途中仍以今天為準，不在旅途中才採用", () => {
    const dates = ["2027-02-04", "2027-02-05", "2027-02-06"];
    expect(initialDayDate(dates, "2027-02-06", "2027-02-04")).toBe("2027-02-06");
    expect(initialDayDate(dates, "2027-01-20", "2027-02-05")).toBe("2027-02-05");
    expect(initialDayDate(dates, "2027-01-20", "2027-03-01")).toBe("2027-02-04");
    expect(initialDayDate(dates, "2027-01-20", null)).toBe("2027-02-04");
  });
});

describe.skipIf(!testDatabaseUrl)("手機閱覽頁的資料", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  const owner: Actor = { kind: "user", userId: "v-owner", isAdmin: false };
  const family: Actor = { kind: "user", userId: "v-family", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "v-stranger", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "v-owner", name: "擁有者", email: "owner@example.com" },
      { id: "v-family", name: "家人", email: "family@example.com" },
      { id: "v-stranger", name: "路人", email: "stranger@example.com" },
    ]);
    await loadMissingSeedsFor(db, "v-owner");
    const [trip] = await db
      .select({ id: trips.id })
      .from(trips)
      .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
      .where(and(eq(tripMembers.userId, "v-owner"), like(trips.title, "%廣島%")));
    tripId = trip.id;
    await addEditor(db, tripId, "family@example.com");
    await db
      .update(bookings)
      .set({ confirmationCode: "QX7Z2P", costAmount: "32000", costCurrency: "TWD" })
      .where(and(eq(bookings.tripId, tripId), eq(bookings.flightNumber, "CI112")));
  });
  afterAll(async () => cleanup());

  it("整趟行程一次取出：每天的主行程、備案、景點卡、項目對應的訂位", async () => {
    const view = (await getTravelView(db, owner, tripId))!;
    expect(view.days.map((d) => d.date)).toEqual(["2026-06-04", "2026-06-05", "2026-06-06", "2026-06-07", "2026-06-08", "2026-06-09"]);
    expect(view.days.map((d) => d.number)).toEqual([1, 2, 3, 4, 5, 6]);
    const first = view.days[0];
    const flight = first.primary.items.find((i) => i.title.includes("CI112"))!;
    expect(flight.booking).toMatchObject({ carrier: "中華航空", number: "CI112", confirmationCode: "QX7Z2P" });
    expect(view.days[4].alternates.map((a) => a.label)).toEqual(["備案：兔子島"]);
    expect(view.days[2].primary.items.some((i) => i.choices.length === 2)).toBe(true);
    expect(Object.keys(view.placeCards).length).toBeGreaterThanOrEqual(12);
    expect(view.canEdit).toBe(true);
    expect(view.tips.map((t) => t.title)).toEqual(["嚴島神社・潮汐", "交通建議", "小提醒"]);
    // 不帶座標
    expect(JSON.stringify(view)).not.toMatch(/geoLat|geoLng/);
  });

  it("同行編輯者看得到確認碼與費用；非成員看不到這趟行程", async () => {
    const view = (await getTravelView(db, family, tripId))!;
    expect(view.arrangements.find((a) => a.number === "CI112")).toMatchObject({ confirmationCode: "QX7Z2P", costAmount: expect.stringMatching(/^32000/) });
    expect(await getTravelView(db, stranger, tripId)).toBeNull();
  });

  it("訪客的資料裡沒有確認碼與費用（不是靠畫面隱藏）；擁有者開放的欄位才看得到", async () => {
    const guest: Actor = { kind: "guest", tripId, revealFields: [] };
    const view = (await getTravelView(db, guest, tripId))!;
    const text = JSON.stringify(view);
    expect(text).not.toContain("QX7Z2P");
    expect(text).not.toContain("32000");
    expect(view.canEdit).toBe(false);
    expect(view.days).toHaveLength(6);

    const revealed = (await getTravelView(db, { kind: "guest", tripId, revealFields: ["confirmationCode"] }, tripId))!;
    const text2 = JSON.stringify(revealed);
    expect(text2).toContain("QX7Z2P");
    expect(text2).not.toContain("32000");
  });

  it("行程列表：旅途中（依行程時區）點進去直接開閱覽頁", async () => {
    const during = await listTripSummaries(db, owner, new Date("2026-06-06T03:00:00Z"));
    const before = await listTripSummaries(db, owner, new Date("2026-05-01T03:00:00Z"));
    // 6/9 是最後一天（離開當天）仍算旅途中；6/10 就不算。
    const last = await listTripSummaries(db, owner, new Date("2026-06-09T12:00:00Z"));
    const after = await listTripSummaries(db, owner, new Date("2026-06-10T12:00:00Z"));
    const pick = (list: Awaited<ReturnType<typeof listTripSummaries>>) => list.find((t) => t.id === tripId)!.traveling;
    expect([pick(before), pick(during), pick(last), pick(after)]).toEqual([false, true, true, false]);
  });
});
