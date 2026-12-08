import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { changeLogs, items, places, tipSections, tripMembers, tripPlaces, trips, tripSegments, users, wishItems } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import {
  addBooking,
  addEditor,
  addItem,
  addSegment,
  addTipSection,
  addTransitLine,
  addVariant,
  checkTrip,
  createTrip,
  deleteTrip,
  getTripView,
  moveItem,
  moveSegment,
  removeItem,
  removeSegment,
  removeVariant,
  setDayWeather,
  setPrimaryVariant,
  setSegmentNights,
  transferNights,
  TripRuleError,
  type TripView,
  UNDO_DEPTH,
  undoLast,
  updateItem,
  updateSegment,
  updateTrip,
  updateVariant,
  upsertTripPlace,
} from "./core";

const ACTOR = "user-owner";

describe.skipIf(!testDatabaseUrl)("行程核心邏輯", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values({ id: ACTOR, name: "擁有者", email: "owner@example.com" });
    for (const name of ["宮島", "廣島", "里斯本", "辛特拉", "科英布拉", "波多", "杜羅河谷", "吉馬良斯"]) {
      const [row] = await db.insert(places).values({ kind: "city", name }).returning();
      city[name] = row.id;
    }
  });

  afterAll(async () => {
    await cleanup();
  });

  // 廣島行程：6/4 出發，宮島 1 晚、廣島 4 晚，6/9 回程。
  const hiroshima = () =>
    createTrip(db, ACTOR, {
      title: "廣島散步",
      startDate: "2026-06-04",
      timezone: "Asia/Tokyo",
      segments: [
        { cityPlaceId: city["宮島"], nights: 1 },
        { cityPlaceId: city["廣島"], nights: 4 },
      ],
    });

  const dates = (view: TripView) => view.segments.map((s) => s.days.map((d) => d.date));
  const primaryOf = (view: TripView, segment: number, day: number) =>
    view.segments[segment].days[day].variants.find((v) => v.isPrimary)!;
  const sight = (title: string, variantId?: string) =>
    ({ kind: "sight", title, source: "user", variantId }) as const;
  const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

  describe("建立行程", () => {
    it("依城市段晚數產生每日，最後一段多出離開當天", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);

      expect(view.trip.totalNights).toBe(5);
      expect(dates(view)).toEqual([
        ["2026-06-04"],
        ["2026-06-05", "2026-06-06", "2026-06-07", "2026-06-08", "2026-06-09"],
      ]);
      for (const day of view.segments.flatMap((s) => s.days)) {
        expect(day.variants.filter((v) => v.isPrimary)).toHaveLength(1);
      }
      const members = await db.select().from(tripMembers).where(eq(tripMembers.tripId, tripId));
      expect(members).toMatchObject([{ userId: ACTOR, role: "owner" }]);
    });

    it("拒絕沒有城市段或零晚的城市段", async () => {
      const base = { title: "測試", startDate: "2026-06-04", timezone: "Asia/Tokyo" };
      await expect(createTrip(db, ACTOR, { ...base, segments: [] })).rejects.toThrow(TripRuleError);
      await expect(
        createTrip(db, ACTOR, { ...base, segments: [{ cityPlaceId: city["廣島"], nights: 0 }] }),
      ).rejects.toThrow(TripRuleError);
    });
  });

  describe("調整晚數", () => {
    it("前面的城市多住一晚，後面的城市日期整段順延，內容留在原本那一天", async () => {
      const tripId = await hiroshima();
      const before = await getTripView(db, tripId);
      const peaceDay = primaryOf(before, 1, 1); // 廣島段第 1 天，原為 6/6
      await addItem(db, tripId, ACTOR, sight("和平紀念公園", peaceDay.id));

      await setSegmentNights(db, tripId, ACTOR, before.segments[0].id, 2);
      const after = await getTripView(db, tripId);

      expect(after.trip.totalNights).toBe(6);
      expect(dates(after)).toEqual([
        ["2026-06-04", "2026-06-05"],
        ["2026-06-06", "2026-06-07", "2026-06-08", "2026-06-09", "2026-06-10"],
      ]);
      expect(after.segments[1].days[1].date).toBe("2026-06-07");
      expect(titles(primaryOf(after, 1, 1).items)).toEqual(["和平紀念公園"]);
      expect(after.unscheduled).toEqual([]);
    });

    it("減少晚數時，被擠掉那天的項目回到未排入，並可排回其他天", async () => {
      const tripId = await hiroshima();
      const first = await getTripView(db, tripId);
      await setSegmentNights(db, tripId, ACTOR, first.segments[0].id, 2);
      const grown = await getTripView(db, tripId);
      const itemId = await addItem(db, tripId, ACTOR, sight("大聖院", primaryOf(grown, 0, 1).id));

      await setSegmentNights(db, tripId, ACTOR, grown.segments[0].id, 1);
      const shrunk = await getTripView(db, tripId);

      expect(dates(shrunk)[0]).toEqual(["2026-06-04"]);
      expect(titles(shrunk.unscheduled)).toEqual(["大聖院"]);

      await moveItem(db, tripId, ACTOR, itemId, primaryOf(shrunk, 0, 0).id);
      const placed = await getTripView(db, tripId);
      expect(placed.unscheduled).toEqual([]);
      expect(titles(primaryOf(placed, 0, 0).items)).toEqual(["大聖院"]);
    });

    it("最後一段增減晚數時，離開當天的內容留在最後一天", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const last = view.segments[1];
      await addItem(db, tripId, ACTOR, sight("搭機返台", primaryOf(view, 1, 4).id));
      await addItem(db, tripId, ACTOR, sight("尾道", primaryOf(view, 1, 3).id));

      await setSegmentNights(db, tripId, ACTOR, last.id, 5);
      const grown = await getTripView(db, tripId);
      expect(grown.segments[1].days).toHaveLength(6);
      expect(titles(primaryOf(grown, 1, 5).items)).toEqual(["搭機返台"]);
      expect(grown.segments[1].days[5].date).toBe("2026-06-10");
      expect(titles(primaryOf(grown, 1, 3).items)).toEqual(["尾道"]);

      await setSegmentNights(db, tripId, ACTOR, last.id, 3);
      const shrunk = await getTripView(db, tripId);
      expect(shrunk.segments[1].days).toHaveLength(4);
      expect(titles(primaryOf(shrunk, 1, 3).items)).toEqual(["搭機返台"]);
      expect(shrunk.segments[1].days[3].date).toBe("2026-06-08");
      expect(titles(shrunk.unscheduled)).toEqual(["尾道"]);
    });
  });

  describe("城市段增刪與排序", () => {
    it("在最後加一個城市：原本最後一段少掉離開當天，新的一段接手", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      await addItem(db, tripId, ACTOR, sight("搭機返台", primaryOf(view, 1, 4).id));

      await addSegment(db, tripId, ACTOR, { cityPlaceId: city["波多"], nights: 2 });
      const after = await getTripView(db, tripId);

      expect(after.trip.totalNights).toBe(7);
      expect(dates(after)).toEqual([
        ["2026-06-04"],
        ["2026-06-05", "2026-06-06", "2026-06-07", "2026-06-08"],
        ["2026-06-09", "2026-06-10", "2026-06-11"],
      ]);
      expect(titles(after.unscheduled)).toEqual(["搭機返台"]);
    });

    it("可插在中間、可移除、可調換順序，日期隨之重算", async () => {
      const tripId = await hiroshima();
      const middle = await addSegment(db, tripId, ACTOR, {
        cityPlaceId: city["波多"],
        nights: 2,
        atOrder: 1,
      });
      let view = await getTripView(db, tripId);
      expect(view.segments.map((s) => s.nights)).toEqual([1, 2, 4]);
      expect(view.segments[2].days[0].date).toBe("2026-06-07");

      await moveSegment(db, tripId, ACTOR, middle, 0);
      view = await getTripView(db, tripId);
      expect(view.segments.map((s) => s.nights)).toEqual([2, 1, 4]);
      expect(view.segments.map((s) => s.order)).toEqual([0, 1, 2]);
      expect(view.segments[1].days[0].date).toBe("2026-06-06");

      await removeSegment(db, tripId, ACTOR, middle);
      view = await getTripView(db, tripId);
      expect(view.trip.totalNights).toBe(5);
      expect(view.segments[0].days[0].date).toBe("2026-06-04");
    });

    it("不能移除最後僅存的城市段，也不能動到別趟行程的城市段", async () => {
      const tripId = await createTrip(db, ACTOR, {
        title: "單城市",
        startDate: "2026-06-04",
        timezone: "Asia/Tokyo",
        segments: [{ cityPlaceId: city["廣島"], nights: 2 }],
      });
      const view = await getTripView(db, tripId);
      await expect(removeSegment(db, tripId, ACTOR, view.segments[0].id)).rejects.toThrow(
        "行程至少要有一個城市段",
      );

      const other = await getTripView(db, await hiroshima());
      await expect(setSegmentNights(db, tripId, ACTOR, other.segments[0].id, 3)).rejects.toThrow(
        "找不到這個城市段",
      );
    });
  });

  describe("備案版本", () => {
    it("可新增備案並切換為主版本，每天始終恰有一個主版本", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const day = view.segments[1].days[3];
      const backup = await addVariant(db, tripId, ACTOR, day.id, {
        label: "備案：兔子島",
        summary: "若對尾道興趣不大，改去大久野島。",
        condition: "想換口味",
      });

      await setPrimaryVariant(db, tripId, ACTOR, backup);
      const after = await getTripView(db, tripId);
      const variants = after.segments[1].days[3].variants;
      expect(variants.filter((v) => v.isPrimary).map((v) => v.label)).toEqual(["備案：兔子島"]);
      expect(variants).toHaveLength(2);
    });

    it("主版本不能移除；移除備案時項目回到未排入", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const day = view.segments[1].days[0];
      const primary = primaryOf(view, 1, 0);
      const backup = await addVariant(db, tripId, ACTOR, day.id, { label: "雨天備案" });
      await addItem(db, tripId, ACTOR, sight("縮景園", backup));

      await expect(removeVariant(db, tripId, ACTOR, primary.id)).rejects.toThrow("主版本不能移除");
      await removeVariant(db, tripId, ACTOR, backup);

      const after = await getTripView(db, tripId);
      expect(after.segments[1].days[0].variants).toHaveLength(1);
      expect(titles(after.unscheduled)).toEqual(["縮景園"]);
    });
  });

  describe("項目", () => {
    it("新增依序排在最後；可在同一天內調整順序、搬到別天、刪除後重新編號", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const dayA = primaryOf(view, 1, 0).id;
      const dayB = primaryOf(view, 1, 1).id;
      const a = await addItem(db, tripId, ACTOR, sight("原爆圓頂館", dayA));
      const b = await addItem(db, tripId, ACTOR, sight("和平紀念資料館", dayA));
      const c = await addItem(db, tripId, ACTOR, sight("紙鶴塔", dayA));

      await moveItem(db, tripId, ACTOR, c, dayA, 0);
      let after = await getTripView(db, tripId);
      expect(titles(primaryOf(after, 1, 0).items)).toEqual(["紙鶴塔", "原爆圓頂館", "和平紀念資料館"]);

      await moveItem(db, tripId, ACTOR, a, dayB);
      await removeItem(db, tripId, ACTOR, c);
      after = await getTripView(db, tripId);
      expect(primaryOf(after, 1, 0).items.map((i) => [i.title, i.order])).toEqual([
        ["和平紀念資料館", 0],
      ]);
      expect(titles(primaryOf(after, 1, 1).items)).toEqual(["原爆圓頂館"]);
      expect(b).toBeTruthy();
    });

    it("拖到另一個時段時一併改時間，一步還原", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const day = primaryOf(view, 1, 0).id;
      const a = await addItem(db, tripId, ACTOR, { ...sight("早上的", day), time: { type: "slot", slot: "morning" } });
      const b = await addItem(db, tripId, ACTOR, { ...sight("晚上的", day), time: { type: "clock", start: "19:30" } });

      await moveItem(db, tripId, ACTOR, b, day, 0, { time: { type: "slot", slot: "afternoon" } });
      let after = await getTripView(db, tripId);
      expect(primaryOf(after, 1, 0).items.map((i) => [i.title, i.time])).toEqual([
        ["晚上的", { type: "slot", slot: "afternoon" }],
        ["早上的", { type: "slot", slot: "morning" }],
      ]);
      await moveItem(db, tripId, ACTOR, a, day, undefined, { time: null });
      after = await getTripView(db, tripId);
      expect(primaryOf(after, 1, 0).items.find((i) => i.id === a)?.time).toBeNull();

      await undoLast(db, tripId);
      await undoLast(db, tripId);
      after = await getTripView(db, tripId);
      expect(primaryOf(after, 1, 0).items.map((i) => [i.title, i.time])).toEqual([
        ["早上的", { type: "slot", slot: "morning" }],
        ["晚上的", { type: "clock", start: "19:30" }],
      ]);
      await expect(moveItem(db, tripId, ACTOR, a, day, 0, { time: { type: "clock", start: "25:00" } })).rejects.toThrow("時間格式");
    });

    it("支援時段、擇一選項與入住動作，並套用驗證規則", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const variantId = primaryOf(view, 1, 1).id;

      const choice = await addItem(db, tripId, ACTOR, {
        kind: "sight",
        title: "廣島城與縮景園二擇一",
        source: "user",
        variantId,
        time: { type: "slot", slot: "afternoon" },
        choicePlaceIds: [city["廣島"], city["宮島"]],
      });
      await updateItem(db, tripId, ACTOR, choice, { isKey: true, time: { type: "clock", start: "14:00" } });
      const after = await getTripView(db, tripId);
      expect(primaryOf(after, 1, 1).items[0]).toMatchObject({
        isKey: true,
        time: { type: "clock", start: "14:00" },
        updatedBy: ACTOR,
      });

      await expect(
        addItem(db, tripId, ACTOR, { ...sight("嚴島神社", variantId), lodgingAction: "check_in" }),
      ).rejects.toThrow("入住與退房只能用在住宿項目");
      await expect(
        updateItem(db, tripId, ACTOR, choice, { lodgingAction: "check_out" }),
      ).rejects.toThrow("入住與退房只能用在住宿項目");
      await expect(
        addItem(db, tripId, ACTOR, { ...sight("嚴島神社", variantId), time: { type: "clock", start: "9點" } as never }),
      ).rejects.toThrow(TripRuleError);
    });

    it("不能把項目放進別趟行程的版本", async () => {
      const tripId = await hiroshima();
      const other = await getTripView(db, await hiroshima());
      await expect(
        addItem(db, tripId, ACTOR, sight("誤放", primaryOf(other, 0, 0).id)),
      ).rejects.toThrow("找不到這個版本");
    });
  });

  describe("總天數固定，城市之間調配晚數", () => {
    it("宮島多一晚、廣島少一晚：總天數與回程日不變，廣島段的內容整段往後一天", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const [miyajima, city] = view.segments;
      await addItem(db, tripId, ACTOR, sight("和平紀念公園", primaryOf(view, 1, 1).id));
      await addItem(db, tripId, ACTOR, sight("搭機返台", primaryOf(view, 1, 4).id));
      await addItem(db, tripId, ACTOR, sight("尾道", primaryOf(view, 1, 3).id));

      await transferNights(db, tripId, ACTOR, {
        fromSegmentId: city.id,
        toSegmentId: miyajima.id,
        nights: 1,
      });
      const after = await getTripView(db, tripId);

      expect(after.trip.totalNights).toBe(5);
      expect(dates(after)).toEqual([
        ["2026-06-04", "2026-06-05"],
        ["2026-06-06", "2026-06-07", "2026-06-08", "2026-06-09"],
      ]);
      expect(titles(primaryOf(after, 1, 1).items)).toEqual(["和平紀念公園"]);
      expect(titles(primaryOf(after, 1, 3).items)).toEqual(["搭機返台"]);
      // 廣島段少了一般日的最後一天（原 6/8），那天的項目回到未排入。
      expect(titles(after.unscheduled)).toEqual(["尾道"]);
    });

    it("調出的晚數不能讓城市段少於一晚，也不能調給自己", async () => {
      const tripId = await hiroshima();
      const [miyajima, city] = (await getTripView(db, tripId)).segments;
      await expect(
        transferNights(db, tripId, ACTOR, { fromSegmentId: miyajima.id, toSegmentId: city.id, nights: 1 }),
      ).rejects.toThrow("最多能調出 0 晚");
      await expect(
        transferNights(db, tripId, ACTOR, { fromSegmentId: city.id, toSegmentId: city.id, nights: 1 }),
      ).rejects.toThrow(TripRuleError);
    });

    it("一次調配只算一步，還原後回到調配前", async () => {
      const tripId = await hiroshima();
      const [miyajima, city] = (await getTripView(db, tripId)).segments;
      await transferNights(db, tripId, ACTOR, { fromSegmentId: city.id, toSegmentId: miyajima.id, nights: 2 });
      expect((await undoLast(db, tripId))?.action).toBe("transfer_nights");
      const view = await getTripView(db, tripId);
      expect(view.segments.map((s) => s.nights)).toEqual([1, 4]);
    });
  });

  describe("行程、城市段、版本與每日的其他欄位", () => {
    it("修改行程屬性；改出發日時整趟日期一起平移", async () => {
      const tripId = await hiroshima();
      await updateTrip(db, tripId, ACTOR, { subtitle: "ひろしま さんぽ", status: "completed", startDate: "2026-06-05" });
      const view = await getTripView(db, tripId);
      expect(view.trip).toMatchObject({ subtitle: "ひろしま さんぽ", status: "completed" });
      expect(view.segments[1].days[4].date).toBe("2026-06-10");
      await expect(updateTrip(db, tripId, ACTOR, { startDate: "6/4" })).rejects.toThrow(TripRuleError);
    });

    it("城市段的抵達方式只能引用同一趟行程的路線", async () => {
      const tripId = await hiroshima();
      const other = await hiroshima();
      const segmentId = (await getTripView(db, tripId)).segments[1].id;
      const lineId = await addTransitLine(db, tripId, { name: "JR 山陽本線", mode: "train" });
      const foreignLine = await addTransitLine(db, other, { name: "廣電", mode: "tram" });

      await updateSegment(db, tripId, ACTOR, segmentId, {
        arrival: { legs: [{ mode: "ferry" }, { mode: "train", lineId, toStation: "廣島" }] },
        note: "宮島退房後移動",
      });
      const view = await getTripView(db, tripId);
      expect(view.segments[1].arrival?.legs).toHaveLength(2);
      expect(view.segments[1].note).toBe("宮島退房後移動");

      await expect(
        updateSegment(db, tripId, ACTOR, segmentId, {
          arrival: { legs: [{ mode: "tram", lineId: foreignLine }] },
        }),
      ).rejects.toThrow("找不到這條交通路線");
      await expect(
        updateSegment(db, tripId, ACTOR, segmentId, { suggestedNightsMin: 3, suggestedNightsMax: 2 }),
      ).rejects.toThrow(TripRuleError);
    });

    it("修改版本的標題與說明；寫入天氣時檢查格式", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const variant = primaryOf(view, 1, 3);
      await updateVariant(db, tripId, ACTOR, variant.id, {
        title: "尾道文青小旅行",
        localTitle: "尾道さんぽ",
        summary: "搭 JR 到尾道",
      });
      await expect(updateVariant(db, tripId, ACTOR, variant.id, { label: " " })).rejects.toThrow(TripRuleError);

      const dayId = view.segments[1].days[3].id;
      const weather = {
        highC: 27,
        lowC: 19,
        rainProbability: 30,
        provider: "Open-Meteo",
        fetchedAt: "2026-06-01T00:00:00Z",
      };
      await setDayWeather(db, tripId, dayId, weather);
      await expect(setDayWeather(db, tripId, dayId, { ...weather, rainProbability: 120 })).rejects.toThrow(
        TripRuleError,
      );

      const after = await getTripView(db, tripId);
      expect(primaryOf(after, 1, 3)).toMatchObject({
        title: "尾道文青小旅行",
        localTitle: "尾道さんぽ",
        summary: "搭 JR 到尾道",
      });
      expect(after.segments[1].days[3].weather).toMatchObject({ highC: 27, provider: "Open-Meteo" });
    });
  });

  describe("願望清單條目的狀態", () => {
    it("排進某一天就是已排入；移回未排入或刪除就回到想去；還原也跟著變", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const [wish] = await db.insert(wishItems).values({ userId: ACTOR, rawInput: "尾道貓之細道" }).returning();
      const status = async () => (await db.select().from(wishItems).where(eq(wishItems.id, wish.id)))[0].status;

      const itemId = await addItem(db, tripId, ACTOR, { ...sight("貓之細道"), wishItemId: wish.id });
      expect(await status()).toBe("open");
      await moveItem(db, tripId, ACTOR, itemId, primaryOf(view, 1, 3).id);
      expect(await status()).toBe("scheduled");
      await moveItem(db, tripId, ACTOR, itemId, null);
      expect(await status()).toBe("open");
      await undoLast(db, tripId);
      expect(await status()).toBe("scheduled");
      await removeItem(db, tripId, ACTOR, itemId);
      expect(await status()).toBe("open");

      // 使用者標記為去過的，不會被自動改掉。
      await db.update(wishItems).set({ status: "done" }).where(eq(wishItems.id, wish.id));
      await undoLast(db, tripId);
      expect(await status()).toBe("done");
    });
  });

  describe("修改項目", () => {
    it("值為 null 的欄位會被清除，未提供的欄位不變", async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const itemId = await addItem(db, tripId, ACTOR, {
        ...sight("嚴島神社", primaryOf(view, 0, 0).id),
        time: { type: "clock", start: "17:30" },
        description: "夕照",
        arrival: { legs: [{ mode: "ferry" }] },
      });
      await updateItem(db, tripId, ACTOR, itemId, { time: null, arrival: null, isKey: true });
      const item = primaryOf(await getTripView(db, tripId), 0, 0).items[0];
      expect(item).toMatchObject({ time: null, arrival: null, isKey: true, description: "夕照" });
      await expect(updateItem(db, tripId, ACTOR, itemId, { title: null })).rejects.toThrow(TripRuleError);
    });
  });

  describe("行程附屬資料", () => {
    it("景點卡同一地點只有一張，再次寫入是更新；門票資訊要附取得日期", async () => {
      const tripId = await hiroshima();
      const [spot] = await db.insert(places).values({ kind: "sight", name: "嚴島神社" }).returning();
      const card = { placeId: spot.id, area: "宮島", isMustSee: true, source: "parsed" } as const;
      const first = await upsertTripPlace(db, tripId, { ...card, blurb: "海上大鳥居" });
      const second = await upsertTripPlace(db, tripId, { ...card, blurb: "浮在海上的朱紅大鳥居" });
      expect(second).toBe(first);
      const rows = await db.select().from(tripPlaces).where(eq(tripPlaces.tripId, tripId));
      expect(rows).toMatchObject([{ blurb: "浮在海上的朱紅大鳥居", isMustSee: true }]);

      await expect(upsertTripPlace(db, tripId, { ...card, ticketInfo: "成人 ¥300" })).rejects.toThrow(
        "門票與開放時間必須附上取得日期",
      );
    });

    it("行程資訊依加入順序排列", async () => {
      const tripId = await hiroshima();
      await addTipSection(db, tripId, { title: "潮汐", items: [{ label: "滿潮", text: "鳥居浮在海上" }] });
      await addTipSection(db, tripId, { title: "交通建議", items: [{ text: "市內搭路面電車" }] });
      const rows = await db.select().from(tipSections).where(eq(tipSections.tripId, tripId));
      expect(rows.sort((a, b) => a.order - b.order).map((r) => r.title)).toEqual(["潮汐", "交通建議"]);
    });

    it("項目只能引用同一趟行程的訂位；住宿訂位必須有地點", async () => {
      const tripId = await hiroshima();
      const other = await hiroshima();
      const view = await getTripView(db, tripId);
      const flight = await addBooking(db, tripId, {
        kind: "flight",
        source: "parsed",
        airline: "中華航空",
        flightNumber: "CI112",
      });
      const foreign = await addBooking(db, other, { kind: "flight", source: "parsed" });

      await addItem(db, tripId, ACTOR, {
        ...sight("搭乘 CI112", primaryOf(view, 0, 0).id),
        kind: "flight",
        bookingId: flight,
      });
      await expect(
        addItem(db, tripId, ACTOR, { ...sight("別人的航班", primaryOf(view, 0, 0).id), bookingId: foreign }),
      ).rejects.toThrow("找不到這筆訂位");
      await expect(addBooking(db, tripId, { kind: "lodging", source: "parsed" })).rejects.toThrow(
        "住宿訂位必須指定地點",
      );
      await checkTrip(db, tripId);
    });
  });

  describe("刪除行程", () => {
    it("連同所有附屬資料一起刪除，不影響其他行程；地點保留，願望條目回到想去", async () => {
      const tripId = await hiroshima();
      const other = await hiroshima();
      const view = await getTripView(db, tripId);
      const [wish] = await db.insert(wishItems).values({ userId: ACTOR, rawInput: "宮島牡蠣" }).returning();
      const [spot] = await db.insert(places).values({ kind: "sight", name: "嚴島神社" }).returning();
      const flight = await addBooking(db, tripId, { kind: "flight", source: "parsed" });
      await addItem(db, tripId, ACTOR, {
        ...sight("烤牡蠣", primaryOf(view, 0, 0).id),
        wishItemId: wish.id,
        bookingId: flight,
      });
      await addVariant(db, tripId, ACTOR, view.segments[1].days[0].id, { label: "雨天備案" });
      await upsertTripPlace(db, tripId, { placeId: spot.id, source: "parsed" });
      await addTipSection(db, tripId, { title: "潮汐", items: [{ text: "看潮汐表" }] });
      await db.insert(users).values({ id: "user-editor-del", name: "同行者", email: "editor-del@example.com" });
      await addEditor(db, tripId, "editor-del@example.com");
      expect((await db.select().from(wishItems).where(eq(wishItems.id, wish.id)))[0].status).toBe("scheduled");

      await deleteTrip(db, tripId);

      expect(await db.select().from(trips).where(eq(trips.id, tripId))).toEqual([]);
      expect(await db.select().from(tripSegments).where(eq(tripSegments.tripId, tripId))).toEqual([]);
      expect(await db.select().from(items).where(eq(items.tripId, tripId))).toEqual([]);
      expect(await db.select().from(tripMembers).where(eq(tripMembers.tripId, tripId))).toEqual([]);
      expect(await db.select().from(changeLogs).where(eq(changeLogs.tripId, tripId))).toEqual([]);
      expect(await db.select().from(places).where(eq(places.id, spot.id))).toHaveLength(1);
      expect((await db.select().from(wishItems).where(eq(wishItems.id, wish.id)))[0].status).toBe("open");
      await checkTrip(db, other);

      await expect(deleteTrip(db, tripId)).rejects.toThrow("找不到這趟行程");
    });
  });

  describe("修改紀錄與還原", () => {
    const logCount = async (tripId: string) =>
      (await db.select().from(changeLogs).where(eq(changeLogs.tripId, tripId))).length;

    it("還原上一步：被擠掉的那天與項目位置都回來，可連續往回", async () => {
      const tripId = await hiroshima();
      const start = await getTripView(db, tripId);
      const itemId = await addItem(db, tripId, ACTOR, sight("尾道", primaryOf(start, 1, 3).id));
      const withItem = await getTripView(db, tripId);

      await setSegmentNights(db, tripId, ACTOR, start.segments[1].id, 2);
      expect(titles((await getTripView(db, tripId)).unscheduled)).toEqual(["尾道"]);

      expect(await undoLast(db, tripId)).toMatchObject({ action: "set_segment_nights" });
      const undone = await getTripView(db, tripId);
      expect(undone).toEqual(withItem);
      expect(primaryOf(undone, 1, 3).items[0].id).toBe(itemId);

      expect(await undoLast(db, tripId)).toMatchObject({ action: "add_item" });
      expect((await getTripView(db, tripId)).segments).toEqual(start.segments);
      expect(await undoLast(db, tripId)).toBeNull();
    });

    it("還原被移除的城市段與備案切換", async () => {
      const tripId = await hiroshima();
      const start = await getTripView(db, tripId);
      const day = start.segments[1].days[2];
      const backup = await addVariant(db, tripId, ACTOR, day.id, { label: "備案" });
      await addItem(db, tripId, ACTOR, sight("本通商店街", primaryOf(start, 1, 2).id));
      const prepared = await getTripView(db, tripId);

      await setPrimaryVariant(db, tripId, ACTOR, backup);
      await removeSegment(db, tripId, ACTOR, start.segments[0].id);
      expect((await getTripView(db, tripId)).segments).toHaveLength(1);

      await undoLast(db, tripId);
      await undoLast(db, tripId);
      expect(await getTripView(db, tripId)).toEqual(prepared);
    });

    it("失敗的修改不留下任何變更與紀錄", async () => {
      const tripId = await hiroshima();
      const before = await getTripView(db, tripId);
      const logs = await logCount(tripId);

      await expect(setSegmentNights(db, tripId, ACTOR, before.segments[0].id, 0)).rejects.toThrow();
      await expect(
        removeVariant(db, tripId, ACTOR, primaryOf(before, 0, 0).id),
      ).rejects.toThrow();

      expect(await getTripView(db, tripId)).toEqual(before);
      expect(await logCount(tripId)).toBe(logs);
    });

    it(`只保留最近 ${UNDO_DEPTH} 步可還原，更早的紀錄仍在但不佔快照空間`, async () => {
      const tripId = await hiroshima();
      const view = await getTripView(db, tripId);
      const variantId = primaryOf(view, 1, 0).id;
      for (let i = 0; i < UNDO_DEPTH + 3; i++) {
        await addItem(db, tripId, ACTOR, sight(`項目 ${i}`, variantId));
      }
      const logs = await db.select().from(changeLogs).where(eq(changeLogs.tripId, tripId));
      expect(logs).toHaveLength(UNDO_DEPTH + 3);
      expect(logs.filter((l) => l.before !== null)).toHaveLength(UNDO_DEPTH);
    });
  });

  describe("長行程（約 24 晚、六個城市段）", () => {
    it("結構、日期與調整都正確", async () => {
      const plan: [string, number][] = [
        ["里斯本", 6],
        ["辛特拉", 2],
        ["科英布拉", 3],
        ["波多", 7],
        ["杜羅河谷", 2],
        ["吉馬良斯", 4],
      ];
      const tripId = await createTrip(db, ACTOR, {
        title: "葡萄牙春節",
        startDate: "2027-02-04",
        timezone: "Europe/Lisbon",
        segments: plan.map(([name, nights]) => ({ cityPlaceId: city[name], nights })),
      });
      let view = await getTripView(db, tripId);
      const allDates = () => dates(view).flat();

      expect(view.trip.totalNights).toBe(24);
      expect(allDates()).toHaveLength(25);
      expect(allDates()[0]).toBe("2027-02-04");
      expect(allDates()[24]).toBe("2027-02-28");
      expect(new Set(allDates()).size).toBe(25);

      // 每天放一個項目，再把波多減少兩晚、里斯本增加一晚。
      for (const [s, segment] of view.segments.entries()) {
        for (const [d] of segment.days.entries()) {
          await addItem(db, tripId, ACTOR, sight(`${plan[s][0]} 第 ${d} 天`, primaryOf(view, s, d).id));
        }
      }
      await setSegmentNights(db, tripId, ACTOR, view.segments[3].id, 5);
      await setSegmentNights(db, tripId, ACTOR, view.segments[0].id, 7);
      view = await getTripView(db, tripId);

      expect(view.trip.totalNights).toBe(23);
      expect(allDates()).toHaveLength(24);
      expect(new Set(allDates()).size).toBe(24);
      expect(allDates()[23]).toBe("2027-02-27");
      expect(titles(view.unscheduled)).toEqual(["波多 第 5 天", "波多 第 6 天"]);
      // 波多之後的城市內容整段平移，仍在自己的那一天。
      expect(titles(primaryOf(view, 4, 0).items)).toEqual(["杜羅河谷 第 0 天"]);
      expect(view.segments[4].days[0].date).toBe("2027-02-21");
      expect(titles(primaryOf(view, 5, 4).items)).toEqual(["吉馬良斯 第 4 天"]);
      expect(primaryOf(view, 0, 6).items).toEqual([]);
    });
  });
});
