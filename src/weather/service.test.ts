import { and, eq, like } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Db } from "@/db/client";
import { tripMembers, trips, users } from "@/db/schema";
import { loadMissingSeedsFor } from "@/seed/load";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { getTripView } from "@/trip/core";

import { openMeteo, type WeatherProvider } from "./provider";
import { DAILY_CALL_LIMIT, refreshTripWeather, tripsInForecastWindow } from "./service";
import { forecastWindow, inForecastWindow } from "./window";

function fakeProvider(options: { unknownCity?: string } = {}) {
  const calls: string[] = [];
  const provider: WeatherProvider = {
    name: "測試天氣",
    async locate(name) {
      calls.push(`locate:${name}`);
      return name === options.unknownCity ? null : { latitude: 34.4, longitude: 132.45 };
    },
    async forecast(_location, from, to) {
      calls.push(`forecast:${from}..${to}`);
      const out = [];
      for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
        out.push({ date: d.toISOString().slice(0, 10), highC: 27.4, lowC: 19.6, rainProbability: 40 });
      }
      return out;
    },
  };
  return { provider, calls };
}

describe("天氣預報的日期範圍", () => {
  it("今天起七天（含今天）", () => {
    expect(forecastWindow("2027-02-01")).toEqual({ from: "2027-02-01", to: "2027-02-07" });
    expect(inForecastWindow("2027-02-07", "2027-02-01")).toBe(true);
    expect(inForecastWindow("2027-02-08", "2027-02-01")).toBe(false);
    expect(inForecastWindow("2027-01-31", "2027-02-01")).toBe(false);
  });
});

describe("Open-Meteo 的呼叫", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("地名查詢與每日預報的參數與解析；缺溫度的日子略過、降雨機率限制在 0 到 100", async () => {
    const urls: URL[] = [];
    vi.stubGlobal("fetch", async (input: URL) => {
      urls.push(input);
      const body = input.hostname.startsWith("geocoding")
        ? { results: [{ latitude: 38.72, longitude: -9.13 }] }
        : {
            daily: {
              time: ["2027-02-03", "2027-02-04", "2027-02-05"],
              temperature_2m_max: [16.2, null, 15],
              temperature_2m_min: [9.1, 8, 7.5],
              precipitation_probability_max: [35, 50, 130],
            },
          };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const location = await openMeteo.locate("Lisbon");
    expect(location).toEqual({ latitude: 38.72, longitude: -9.13 });
    expect(urls[0].searchParams.get("name")).toBe("Lisbon");
    const forecast = await openMeteo.forecast(location!, "2027-02-03", "2027-02-05");
    expect(forecast).toEqual([
      { date: "2027-02-03", highC: 16.2, lowC: 9.1, rainProbability: 35 },
      { date: "2027-02-05", highC: 15, lowC: 7.5, rainProbability: 100 },
    ]);
    expect(urls[1].searchParams.get("start_date")).toBe("2027-02-03");
    expect(urls[1].searchParams.get("daily")).toContain("precipitation_probability_max");
  });

  it("服務回應錯誤時丟出錯誤，不寫入", async () => {
    vi.stubGlobal("fetch", async () => new Response("busy", { status: 503 }));
    await expect(openMeteo.locate("Lisbon")).rejects.toThrow("503");
  });
});

describe.skipIf(!testDatabaseUrl)("取得行程的天氣", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  // 廣島範例行程：2026-06-04 至 06-09，時區 Asia/Tokyo；城市為宮島與廣島。
  const at = (date: string) => new Date(`${date}T03:00:00Z`);

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values({ id: "w-owner", name: "擁有者", email: "owner@example.com" });
    await loadMissingSeedsFor(db, "w-owner");
    const [trip] = await db
      .select({ id: trips.id })
      .from(trips)
      .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
      .where(and(eq(tripMembers.userId, "w-owner"), like(trips.title, "%廣島%")));
    tripId = trip.id;
  });
  afterAll(async () => cleanup());

  const weatherByDate = async () => {
    const view = await getTripView(db, tripId);
    return Object.fromEntries(view.segments.flatMap((s) => s.days.map((d) => [d.date, d.weather])));
  };

  it("出發前七天以外不查；只有在範圍內的行程才會被排程選到", async () => {
    const { provider, calls } = fakeProvider();
    const result = await refreshTripWeather(db, tripId, { provider, now: at("2026-05-20") });
    expect(result).toMatchObject({ updated: 0, reason: expect.stringContaining("七天") });
    expect(calls).toEqual([]);
    expect(await tripsInForecastWindow(db, at("2026-05-20"))).not.toContain(tripId);
    expect(await tripsInForecastWindow(db, at("2026-06-01"))).toContain(tripId);
    expect(await tripsInForecastWindow(db, at("2026-06-09"))).toContain(tripId);
    expect(await tripsInForecastWindow(db, at("2026-06-11"))).not.toContain(tripId);
  });

  it("只寫入七天內的日子，記下來源與取得時間；同一天再查直接略過，隔天或強制重查才再呼叫", async () => {
    const { provider, calls } = fakeProvider();
    const first = await refreshTripWeather(db, tripId, { provider, now: at("2026-06-01") });
    expect(first).toEqual({ updated: 4, skipped: 0 });
    const weather = await weatherByDate();
    expect(weather["2026-06-04"]).toEqual({ highC: 27.4, lowC: 19.6, rainProbability: 40, provider: "測試天氣", fetchedAt: at("2026-06-01").toISOString() });
    expect(weather["2026-06-07"]).not.toBeNull();
    expect(weather["2026-06-08"]).toBeNull();
    // 依城市段查：宮島一次、廣島一次（英文名稱）
    expect(calls.filter((c) => c.startsWith("locate"))).toHaveLength(2);
    expect(calls).toContain("forecast:2026-06-04..2026-06-04");

    calls.length = 0;
    const again = await refreshTripWeather(db, tripId, { provider, now: at("2026-06-01") });
    expect(again).toMatchObject({ updated: 0, skipped: 4, reason: "今天已經取得過天氣" });
    expect(calls).toEqual([]);

    const forced = await refreshTripWeather(db, tripId, { provider, now: at("2026-06-01"), force: true });
    expect(forced.updated).toBe(4);
    const nextDay = await refreshTripWeather(db, tripId, { provider, now: at("2026-06-02") });
    expect(nextDay.updated).toBe(5);
  });

  it(`每趟每天呼叫天氣服務最多 ${DAILY_CALL_LIMIT} 次，達上限時說明原因、不再呼叫`, async () => {
    const { provider, calls } = fakeProvider();
    const now = at("2026-06-05");
    let result = await refreshTripWeather(db, tripId, { provider, now, force: true });
    while (!result.reason) result = await refreshTripWeather(db, tripId, { provider, now, force: true });
    expect(result.reason).toContain("上限");
    expect(calls.length).toBeLessThanOrEqual(DAILY_CALL_LIMIT);
    const before = calls.length;
    await refreshTripWeather(db, tripId, { provider, now, force: true });
    expect(calls.length).toBe(before);
  });

  it("找不到城市位置時說明原因，其他城市照常更新", async () => {
    const { provider } = fakeProvider({ unknownCity: "Miyajima" });
    const result = await refreshTripWeather(db, tripId, { provider, now: at("2026-06-03"), force: true });
    expect(result.reason).toContain("找不到");
    expect(result.updated).toBeGreaterThan(0);
  });
});
