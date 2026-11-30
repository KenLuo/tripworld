import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { count, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";

import type { Db } from "@/db/client";
import { weatherSnapshotSchema } from "@/db/json-types";
import { bookings, places, tipSections, transitLines, tripPlaces, trips, tripSegments } from "@/db/schema";
import {
  bookingInput,
  itemInput,
  placeInput,
  tipSectionInput,
  transitLineInput,
  tripInput,
  tripPlaceInput,
  tripSegmentInput,
} from "@/db/validation";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { checkTrip, getTripView, type TripView } from "@/trip/core";

import { loadSeeds } from "./load";

// 舊行程原檔是給瀏覽器用的 JavaScript，在隔離環境執行後取出資料，用來逐項比對。
function readLegacy(file: string) {
  const source = readFileSync(new URL(`../../docs/reference/${file}`, import.meta.url), "utf8");
  const context: Record<string, unknown> = { window: {} };
  runInNewContext(
    source.replace(/^export \{[^}]*\};?\s*$/m, "") +
      "\n;globalThis.__legacy = typeof DAYS === 'undefined' ? window.TRIP : { META, DAYS, ALT, TIPS, WX };",
    context,
  );
  return context.__legacy as any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const legacyHiroshima = readLegacy("hiroshima-trip-data.js");
const legacyBangkok = readLegacy("bangkok-trip-data.js");

/** 資料庫讀出的空值改為省略，才能用輸入驗證規則檢查。 */
const withoutNulls = (row: object) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null));

function expectValid(schema: z.ZodType, row: object) {
  const result = schema.safeParse(withoutNulls(row));
  expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
}

describe.skipIf(!testDatabaseUrl)("舊行程種子資料", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let ids: Awaited<ReturnType<typeof loadSeeds>>;
  let hiroshima: TripView;
  let bangkok: TripView;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    ids = await loadSeeds(db);
    hiroshima = await getTripView(db, ids.hiroshima!);
    bangkok = await getTripView(db, ids.bangkok!);
  });

  afterAll(async () => {
    await cleanup();
  });

  const days = (view: TripView) => view.segments.flatMap((s) => s.days);
  const primary = (day: TripView["segments"][number]["days"][number]) => day.variants.find((v) => v.isPrimary)!;

  it("載入後每一列資料都通過驗證規則與行程不變條件", async () => {
    for (const view of [hiroshima, bangkok]) {
      const tripId = view.trip.id;
      await checkTrip(db, tripId);
      expectValid(tripInput, view.trip);
      for (const segment of view.segments) {
        const { days: _days, ...row } = segment;
        void _days;
        expectValid(tripSegmentInput, row);
        for (const day of segment.days) {
          if (day.weather) expectValid(weatherSnapshotSchema, day.weather);
          for (const variant of day.variants) {
            for (const item of variant.items) expectValid(itemInput, item);
          }
        }
      }
      expect(view.unscheduled).toEqual([]);

      for (const row of await db.select().from(tripPlaces).where(eq(tripPlaces.tripId, tripId))) {
        expectValid(tripPlaceInput, row);
      }
      for (const row of await db.select().from(tipSections).where(eq(tipSections.tripId, tripId))) {
        expectValid(tipSectionInput, row);
      }
      for (const row of await db.select().from(transitLines).where(eq(transitLines.tripId, tripId))) {
        expectValid(transitLineInput, row);
      }
      for (const row of await db.select().from(bookings).where(eq(bookings.tripId, tripId))) {
        expectValid(bookingInput, row);
      }
    }
    for (const row of await db.select().from(places)) {
      expectValid(placeInput, row);
      expect(row).toMatchObject({ verification: "unverified", providerPlaceId: null, geoLat: null });
    }
  });

  describe("廣島", () => {
    it("宮島 1 晚、廣島 4 晚，6/4 至 6/9 共六天", () => {
      expect(hiroshima.trip).toMatchObject({
        title: "廣島散步",
        subtitle: "ひろしま さんぽ",
        totalNights: 5,
        status: "completed",
      });
      expect(hiroshima.segments.map((s) => s.nights)).toEqual([1, 4]);
      expect(days(hiroshima).map((d) => d.date)).toEqual([
        "2026-06-04",
        "2026-06-05",
        "2026-06-06",
        "2026-06-07",
        "2026-06-08",
        "2026-06-09",
      ]);
    });

    it("每天的標題、說明與項目，和原檔逐項一致", () => {
      const legacyDays = legacyHiroshima.days;
      expect(days(hiroshima)).toHaveLength(legacyDays.length);
      for (const [i, day] of days(hiroshima).entries()) {
        const legacy = legacyDays[i];
        const variant = primary(day);
        expect(variant.title).toBe(legacy.title);
        expect(variant.localTitle).toBe(legacy.titleJa);
        expect(variant.summary).toBe(legacy.summary);
        const legacyItems = legacy.segments.flatMap((s: { items: { text: string }[] }) => s.items);
        expect(variant.items.map((item) => item.title)).toEqual(legacyItems.map((item: { text: string }) => item.text));
        // 原檔有鐘點的項目保留鐘點，其餘用時段，不補造時間。
        for (const [j, item] of variant.items.entries()) {
          const time = legacyItems[j].time;
          expect(item.time).toEqual(time ? { type: "clock", start: time } : expect.objectContaining({ type: "slot" }));
        }
      }
    });

    it("6/8 有兔子島備案（只有說明，沒有項目）", () => {
      const day = days(hiroshima)[4];
      const alternative = day.variants.find((v) => !v.isPrimary)!;
      expect(day.variants).toHaveLength(2);
      expect(alternative.summary).toBe(legacyHiroshima.days[4].altNote);
      expect(alternative.items).toEqual([]);
    });

    it("廣島城與縮景園是擇一項目", () => {
      const choice = primary(days(hiroshima)[2]).items.find((i) => i.title === "廣島城與縮景園二擇一")!;
      expect(choice.choicePlaceIds).toHaveLength(2);
    });

    it("12 張景點卡的簡介、分段、撇步、門票與時間和原檔一致", async () => {
      const cards = await db
        .select({ card: tripPlaces, name: places.name })
        .from(tripPlaces)
        .innerJoin(places, eq(places.id, tripPlaces.placeId))
        .where(eq(tripPlaces.tripId, hiroshima.trip.id));
      expect(cards).toHaveLength(legacyHiroshima.spots.length);
      for (const spot of legacyHiroshima.spots) {
        const found = cards.find((c) => c.name === spot.name);
        expect(found, spot.name).toBeDefined();
        const { card } = found!;
        expect(card).toMatchObject({
          area: spot.area,
          blurb: spot.blurb,
          tips: spot.tips,
          ticketInfo: spot.info.ticket,
          hoursInfo: spot.info.hours,
          isMustSee: !!spot.star,
          isOptional: !!spot.optional,
        });
        // 長篇介紹（heroDesc）轉為第一段「介紹」，其後是原有分段。
        const expectedSections = spot.heroDesc
          ? [{ label: "介紹", body: spot.heroDesc.join("\n\n") }, ...spot.sections]
          : spot.sections;
        expect(card.sections).toEqual(expectedSections);
      }
    });

    it("航班、住宿與三個行程資訊區塊", async () => {
      const rows = await db.select().from(bookings).where(eq(bookings.tripId, hiroshima.trip.id));
      expect(rows.filter((b) => b.kind === "flight").map((b) => b.flightNumber).sort()).toEqual(["CI112", "CI113"]);
      expect(rows.filter((b) => b.kind === "lodging")).toHaveLength(2);
      const tips = await db.select().from(tipSections).where(eq(tipSections.tripId, hiroshima.trip.id));
      const legacyTips = Object.values(legacyHiroshima.tips) as { title: string; titleJa: string }[];
      expect(tips.sort((a, b) => a.order - b.order).map((t) => [t.title, t.localTitle])).toEqual(
        legacyTips.map((t) => [t.title, t.titleJa]),
      );
    });
  });

  describe("曼谷", () => {
    it("單一城市段 4 晚，10/11 至 10/15 共五天，每天都有天氣", () => {
      expect(bangkok.trip).toMatchObject({ theme: "沿著 BTS 走", totalNights: 4, status: "completed" });
      expect(days(bangkok).map((d) => d.date)).toEqual([
        "2026-10-11",
        "2026-10-12",
        "2026-10-13",
        "2026-10-14",
        "2026-10-15",
      ]);
      for (const [i, day] of days(bangkok).entries()) {
        const [highC, lowC, rainProbability, advice] = legacyBangkok.WX[`d${i + 1}`];
        expect(day.weather).toMatchObject({ highC, lowC, rainProbability, advice });
      }
    });

    it("每個停靠點的名稱、說明、重點標記與交通標籤，和原檔逐項一致", async () => {
      const lines = await db.select().from(transitLines).where(eq(transitLines.tripId, bangkok.trip.id));
      expect(lines).toHaveLength(4);
      const lineName = new Map(lines.map((l) => [l.id, l.name]));
      const check = (
        variant: TripView["segments"][number]["days"][number]["variants"][number],
        legacy: { title: string; note: string; stops: { t: string; n: string; d: string; k?: number; b: string[][] }[] },
      ) => {
        expect(variant.title).toBe(legacy.title);
        expect(variant.summary).toBe(legacy.note);
        expect(variant.items.map((i) => i.title)).toEqual(legacy.stops.map((s) => s.n));
        for (const [j, item] of variant.items.entries()) {
          const stop = legacy.stops[j];
          expect(item.description).toBe(stop.d);
          expect(item.isKey).toBe(!!stop.k);
          if (/^\d\d:\d\d$/.test(stop.t)) expect(item.time).toEqual({ type: "clock", start: stop.t });
          else expect(item.time?.type).toBe("slot");
          // 有路線的標籤都要保留在抵達方式裡（含路線）。
          const lineLabels = stop.b.filter(([code]) => code !== "plain");
          const legs = item.arrival?.legs ?? [];
          for (const [code] of lineLabels) {
            const expectedName = { suk: "BTS Sukhumvit 線", sil: "BTS Silom 線", mrt: "MRT 藍線", arl: "機場快線 ARL" }[
              code
            ];
            const inLegs = legs.some((leg) => leg.lineId && lineName.get(leg.lineId) === expectedName);
            const inNote = item.arrival?.note?.includes(code.toUpperCase()) ?? false;
            expect(inLegs || inNote, `${stop.n}：${code}`).toBe(true);
          }
        }
      };
      for (const [i, day] of days(bangkok).entries()) check(primary(day), legacyBangkok.DAYS[i]);

      const day3 = days(bangkok)[2];
      const alternative = day3.variants.find((v) => !v.isPrimary)!;
      check(alternative, legacyBangkok.ALT);
    });

    it("同一地點只建一筆（Or Tor Kor 市場、Ari 出現兩次）", async () => {
      const ari = await db.select().from(places).where(eq(places.name, "Ari 咖啡街區"));
      expect(ari).toHaveLength(1);
    });
  });

  it("重複載入不會產生重複的行程與地點", async () => {
    const counts = async () => ({
      trips: (await db.select({ n: count() }).from(trips))[0].n,
      places: (await db.select({ n: count() }).from(places))[0].n,
    });
    const before = await counts();
    const again = await loadSeeds(db);
    expect(await counts()).toEqual(before);
    expect(again.hiroshima).not.toBe(ids.hiroshima);
    const old = await db.select().from(tripSegments).where(inArray(tripSegments.tripId, [ids.hiroshima!, ids.bangkok!]));
    expect(old).toEqual([]);
    // 讓後續測試讀到最新一次載入的資料。
    ids = again;
  });
});
