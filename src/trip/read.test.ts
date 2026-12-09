import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, users } from "@/db/schema";
import { ensureCityPlace } from "@/places/cities";
import { loadMissingSeedsFor } from "@/seed/load";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { addEditor, createTrip, removeEditor, setSegmentNights, TripRuleError } from "./core";
import { getTripPage, getTripPlaceCards, listTripSummaries } from "./read";

describe.skipIf(!testDatabaseUrl)("行程列表、行程頁與成員", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "u-owner", isAdmin: false };
  const family: Actor = { kind: "user", userId: "u-family", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "u-stranger", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "u-owner", name: "擁有者", email: "owner@example.com" },
      { id: "u-family", name: "家人", email: "family@example.com" },
      { id: "u-stranger", name: "路人", email: "stranger@example.com" },
    ]);
  });

  afterAll(async () => {
    await cleanup();
  });

  const portugal = async () =>
    createTrip(db, "u-owner", {
      title: "葡萄牙",
      startDate: "2027-02-03",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: await ensureCityPlace(db, "里斯本"), nights: 5 },
        { cityPlaceId: await ensureCityPlace(db, "波多"), nights: 4 },
      ],
    });

  it("城市以名稱沿用同一筆未驗證地點；空白名稱被拒絕", async () => {
    const a = await ensureCityPlace(db, " 科英布拉 ");
    const b = await ensureCityPlace(db, "科英布拉");
    expect(a).toBe(b);
    await expect(ensureCityPlace(db, "  ")).rejects.toThrow(TripRuleError);
    const rows = (await db.select().from(places)).filter((p) => p.name === "科英布拉");
    expect(rows).toMatchObject([{ kind: "city", verification: "unverified" }]);
  });

  it("行程頁依權限回傳資料：成員看得到城市與晚數，非成員看不到", async () => {
    const tripId = await portugal();
    const page = await getTripPage(db, owner, tripId);
    expect(page?.segments.map((s) => [s.city.name, s.nights])).toEqual([
      ["里斯本", 5],
      ["波多", 4],
    ]);
    expect(page?.access).toEqual({ role: "owner", canEdit: true, canManageMembers: true, canManageShare: true, canUseAi: true, canExport: true });
    expect(await getTripPage(db, stranger, tripId)).toBeNull();

    await setSegmentNights(db, tripId, "u-owner", page!.segments[0].id, 6);
    expect((await getTripPage(db, owner, tripId))?.trip.totalNights).toBe(10);
  });

  it("以信箱加入同行編輯者；對方要先登入過；不能重複加入；擁有者不能移除", async () => {
    const tripId = await portugal();
    await expect(addEditor(db, tripId, "nobody@example.com")).rejects.toThrow("還沒有登入過");
    await addEditor(db, tripId, " Family@Example.com ");
    await expect(addEditor(db, tripId, "family@example.com")).rejects.toThrow("已經是");

    const asFamily = await getTripPage(db, family, tripId);
    expect(asFamily?.access).toEqual({ role: "editor", canEdit: true, canManageMembers: false, canManageShare: false, canUseAi: false, canExport: false });
    expect(asFamily?.members.map((m) => m.role)).toEqual(["owner", "editor"]);

    await expect(removeEditor(db, tripId, "u-owner")).rejects.toThrow("擁有者不能移除");
    await removeEditor(db, tripId, "u-family");
    expect(await getTripPage(db, family, tripId)).toBeNull();
  });

  it("行程列表只列出自己是成員的行程，附上角色與城市", async () => {
    const list = await listTripSummaries(db, owner);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((t) => t.role === "owner")).toBe(true);
    expect(list[0].cities).toEqual(["里斯本", "波多"]);
    expect(list[0].hasDays).toBe(false);
    expect(await listTripSummaries(db, stranger)).toEqual([]);
  });

  it("範例行程加到使用者名下；再按一次不會重複，也不會覆蓋", async () => {
    expect(await loadMissingSeedsFor(db, "u-stranger")).toEqual(["hiroshima", "bangkok"]);
    expect(await loadMissingSeedsFor(db, "u-stranger")).toEqual([]);
    const list = await listTripSummaries(db, stranger);
    expect(new Set(list.map((t) => t.title))).toEqual(new Set(["曼谷四日行程", "廣島散步"]));
    // 範例行程每天都排好了，列表點進去直接開每日行程。
    expect(list.every((t) => t.hasDays)).toBe(true);
  });

  it("景點頁：廣島範例的十二張景點卡都看得到，附資料取得日期；路人看不到", async () => {
    await loadMissingSeedsFor(db, "u-family");
    const trips = await listTripSummaries(db, family);
    const hiroshima = trips.find((t) => t.title === "廣島散步")!;
    const page = (await getTripPlaceCards(db, family, hiroshima.id))!;
    const withCard = page.places.filter((p) => p.card);
    expect(withCard).toHaveLength(12);
    expect(page.access).toEqual({ canEdit: true, canUseAi: true, canIllustrate: false });
    expect(page.places.every((p) => p.illustration === null)).toBe(true);
    expect(withCard.some((p) => p.card!.ticketInfo && p.card!.infoFetchedAt)).toBe(true);
    expect(withCard.every((p) => !(p.card!.ticketInfo || p.card!.hoursInfo) || p.card!.infoFetchedAt)).toBe(true);
    // 有排進日子的地點附上日期，依日期排序
    const dated = page.places.filter((p) => p.dates.length);
    expect(dated.length).toBeGreaterThan(0);
    expect(dated.map((p) => p.dates[0])).toEqual([...dated.map((p) => p.dates[0])].sort());
    expect(await getTripPlaceCards(db, stranger, hiroshima.id)).toBeNull();
  });
});
