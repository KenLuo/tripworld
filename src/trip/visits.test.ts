import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { addItem, addRecord, addUnplannedItem, createTrip, getTripView, upsertTripPlace } from "./core";
import { getTripPlaceCards } from "./read";
import { getTravelView } from "./travel-view";
import { itemVisitLabel, visitLabel } from "./visit-label";
import { describeVisitsForAi, type Visit, visitedPlaces, visitOrdinals, visitsFromRecords } from "./visits";

// 造訪紀錄（#122）：由旅途記錄推算每個地點去過幾趟；二訪、三訪的標記；排新行程時給 AI 的背景。

const visit = (patch: Partial<Visit>): Visit => ({
  placeId: "tower",
  placeName: "貝倫塔",
  cityPlaceId: "lisbon",
  cityName: "里斯本",
  tripId: "t1",
  tripTitle: "第一次",
  startDate: "2024-03-01",
  ...patch,
});

describe("造訪次數的推算", () => {
  const row = (patch: Partial<Parameters<typeof visitsFromRecords>[0][number]>) => ({
    itemId: "i1",
    tripId: "t1",
    tripTitle: "第一次",
    startDate: "2024-03-01",
    cityPlaceId: "lisbon",
    itemPlaceId: "tower",
    chosenPlaceId: null,
    status: "as_planned" as const,
    recordedAt: new Date("2024-03-02T10:00:00Z"),
    ...patch,
  });

  it("照計畫、有變動、計畫外算去過；最後改成跳過的不算；只有短文的記錄不改變狀態", () => {
    const visits = visitsFromRecords([
      row({ itemId: "a", status: "changed" }),
      row({ itemId: "b", itemPlaceId: "castle", status: "unplanned" }),
      row({ itemId: "c", itemPlaceId: "garden", status: "as_planned" }),
      row({ itemId: "c", itemPlaceId: "garden", status: "skipped", recordedAt: new Date("2024-03-02T12:00:00Z") }),
      row({ itemId: "d", itemPlaceId: "museum", status: "as_planned" }),
      row({ itemId: "d", itemPlaceId: "museum", status: null, recordedAt: new Date("2024-03-02T12:00:00Z") }),
    ]);
    expect(visits.map((v) => v.placeId).sort()).toEqual(["castle", "museum", "tower"]);
  });

  it("擇一項目以記錄選的地點為準；同一趟去兩次只算一次", () => {
    const visits = visitsFromRecords([
      row({ itemId: "a", itemPlaceId: null, chosenPlaceId: "castle" }),
      row({ itemId: "b" }),
      row({ itemId: "c" }),
    ]);
    expect(visits.map((v) => v.placeId).sort()).toEqual(["castle", "tower"]);
  });

  it("第幾訪：只算比這趟早出發的其他行程", () => {
    const visits = [visit({ tripId: "t1" }), visit({ tripId: "t2", startDate: "2025-05-01" }), visit({ tripId: "t3", startDate: "2027-02-04" })];
    expect(visitOrdinals(visits, { id: "t3", startDate: "2027-02-04" }).get("tower")).toBe(3);
    expect(visitOrdinals(visits, { id: "t2", startDate: "2025-05-01" }).get("tower")).toBe(2);
    expect(visitOrdinals(visits, { id: "t1", startDate: "2024-03-01" }).has("tower")).toBe(false);
    // 還沒出發的新行程：以前去過一次就是二訪
    expect(visitOrdinals([visit({})], { id: "new", startDate: "2027-02-04" }).get("tower")).toBe(2);
  });

  it("標記文字：一訪不顯示，二到十用國字", () => {
    expect([visitLabel(undefined), visitLabel(1), visitLabel(2), visitLabel(3), visitLabel(10), visitLabel(12)]).toEqual([
      null,
      null,
      "二訪",
      "三訪",
      "十訪",
      "第 12 訪",
    ]);
  });

  it("項目的標記：擇一項目看記錄選的地點；離線存的舊資料沒有造訪紀錄時不顯示", () => {
    const visits = { tower: "二訪", castle: "三訪" };
    const records = [{ status: "as_planned" as const, recordedAt: "2027-02-04T10:00:00Z", chosenPlaceId: "castle" }];
    expect(itemVisitLabel({ place: { id: "tower" }, records: [] }, visits)).toBe("二訪");
    expect(itemVisitLabel({ place: null, records }, visits)).toBe("三訪");
    expect(itemVisitLabel({ place: { id: "tower" }, records: [] }, undefined)).toBeNull();
  });

  it("給 AI 的背景：依城市列出去過的地方、次數與年份", () => {
    const text = describeVisitsForAi([
      visit({ tripId: "t1" }),
      visit({ tripId: "t2", startDate: "2025-05-01" }),
      visit({ placeId: "tart", placeName: "貝倫蛋塔", tripId: "t2", startDate: "2025-05-01" }),
    ]);
    expect(text).toContain("- 里斯本：貝倫塔（2 次，2024、2025）、貝倫蛋塔（1 次，2025）");
    expect(describeVisitsForAi([])).toBe("");
  });
});

describe.skipIf(!testDatabaseUrl)("造訪紀錄（資料庫）", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let lisbon: string;
  let porto: string;
  let tower: string;
  let tram: string;
  let library: string;

  const dad: Actor = { kind: "user", userId: "v-dad", isAdmin: false };
  const mom: Actor = { kind: "user", userId: "v-mom", isAdmin: false };
  const friend: Actor = { kind: "user", userId: "v-friend", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "v-dad", name: "爸爸", email: "v-dad@example.com" },
      { id: "v-mom", name: "媽媽", email: "v-mom@example.com" },
      { id: "v-friend", name: "朋友", email: "v-friend@example.com" },
    ]);
    [{ id: lisbon }, { id: porto }] = await db
      .insert(places)
      .values([
        { kind: "city", name: "里斯本" },
        { kind: "city", name: "波多" },
      ])
      .returning();
    [{ id: tower }, { id: tram }, { id: library }] = await db
      .insert(places)
      .values([
        { kind: "sight", name: "貝倫塔" },
        { kind: "activity", name: "28 號電車" },
        { kind: "sight", name: "萊羅書店" },
      ])
      .returning();
  });
  afterAll(async () => cleanup());

  /** 一趟行程：第一天在里斯本、第二天在波多；members 為同行的編輯者。 */
  async function trip(owner: string, startDate: string, members: string[] = []) {
    const tripId = await createTrip(db, owner, {
      title: `葡萄牙 ${startDate.slice(0, 4)}`,
      startDate,
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: lisbon, nights: 1 },
        { cityPlaceId: porto, nights: 1 },
      ],
    });
    for (const userId of members) await db.insert(tripMembers).values({ tripId, userId, role: "editor" });
    const view = await getTripView(db, tripId);
    return { tripId, lisbonDay: view.segments[0].days[0].variants[0].id, portoDay: view.segments[1].days[0].variants[0].id };
  }

  const at = (iso: string) => new Date(iso);

  it("同行任何成員打卡就算全家去過；跳過不算；只看本人參加過的行程", async () => {
    const first = await trip("v-dad", "2023-04-01", ["v-mom"]);
    const towerItem = await addItem(db, first.tripId, "v-dad", { variantId: first.lisbonDay, kind: "sight", title: "貝倫塔", placeId: tower, source: "user" });
    const tramItem = await addItem(db, first.tripId, "v-dad", { variantId: first.lisbonDay, kind: "activity", title: "電車", placeId: tram, source: "user" });
    // 媽媽打卡貝倫塔；電車跳過
    await addRecord(db, first.tripId, "v-mom", towerItem, { status: "as_planned", recordedAt: at("2023-04-01T10:00:00Z") });
    await addRecord(db, first.tripId, "v-dad", tramItem, { status: "skipped", recordedAt: at("2023-04-01T11:00:00Z") });
    // 波多補記萊羅書店（AI 整理後帶地點）
    await addUnplannedItem(db, first.tripId, "v-dad", {
      variantId: first.portoDay,
      kind: "sight",
      title: "萊羅書店",
      placeId: library,
      description: "哈利波特迷必訪的書店。",
      record: { recordedAt: at("2023-04-02T10:00:00Z") },
    });
    // 朋友自己的行程也去了貝倫塔，不該算進爸爸的
    const other = await trip("v-friend", "2024-01-01");
    const otherItem = await addItem(db, other.tripId, "v-friend", { variantId: other.lisbonDay, kind: "sight", title: "貝倫塔", placeId: tower, source: "user" });
    await addRecord(db, other.tripId, "v-friend", otherItem, { status: "as_planned", recordedAt: at("2024-01-01T10:00:00Z") });

    const dadVisits = await visitedPlaces(db, "v-dad");
    expect(dadVisits.map((v) => [v.placeName, v.cityName]).sort()).toEqual([
      ["萊羅書店", "波多"],
      ["貝倫塔", "里斯本"],
    ]);
    // 媽媽沒有自己打卡萊羅書店，也算去過
    expect((await visitedPlaces(db, "v-mom")).map((v) => v.placeName).sort()).toEqual(["萊羅書店", "貝倫塔"]);
    expect((await visitedPlaces(db, "v-dad", { cityPlaceIds: [porto] })).map((v) => v.placeName)).toEqual(["萊羅書店"]);
    expect(await visitedPlaces(db, "v-dad", { exceptTripId: first.tripId })).toEqual([]);

    // 第二次去：景點卡與閱覽頁標示二訪，並可沿用上次寫的景點卡
    await upsertTripPlace(db, first.tripId, { placeId: tower, blurb: "大航海時代的守望塔", area: "貝倫區", source: "user" });
    const second = await trip("v-dad", "2027-02-04", ["v-mom"]);
    await addItem(db, second.tripId, "v-dad", { variantId: second.lisbonDay, kind: "sight", title: "貝倫塔", placeId: tower, source: "user" });
    await addItem(db, second.tripId, "v-dad", { variantId: second.lisbonDay, kind: "activity", title: "電車", placeId: tram, source: "user" });
    const cards = (await getTripPlaceCards(db, dad, second.tripId, null))!;
    const towerCard = cards.places.find((p) => p.placeId === tower)!;
    expect(towerCard.visit).toBe("二訪");
    expect(towerCard.previous).toMatchObject({ tripTitle: "葡萄牙 2023", blurb: "大航海時代的守望塔", area: "貝倫區" });
    expect(cards.places.find((p) => p.placeId === tram)!.visit).toBeNull();

    const travel = (await getTravelView(db, mom, second.tripId))!;
    expect(travel.visits[tower]).toBe("二訪");
    expect(travel.visits[tram]).toBeUndefined();
    // 分享頁的訪客：即使擁有者開放了短文與打卡，也沒有造訪紀錄
    const guest: Actor = { kind: "guest", tripId: second.tripId, revealFields: ["recordNotes", "photos"] };
    expect((await getTravelView(db, guest, second.tripId))!.visits).toEqual({});
    expect((await getTripPlaceCards(db, guest, second.tripId, null))!.places.every((p) => p.visit === null && p.previous === null)).toBe(true);
    // 朋友不是這趟的成員，看不到；即使看得到，也只算朋友自己的行程
    expect(await getTripPlaceCards(db, friend, second.tripId, null)).toBeNull();
  });
});
