import { describe, expect, it } from "vitest";

import { ROUTE_MAX_STOPS, routeLink, routeStops, shortDate, transitLegs, zonedDate, zonedDateTime, zonedMonthDayTime, zonedTime } from "./format";

describe("畫面的日期格式", () => {
  it("短日期附星期", () => {
    expect(shortDate("2027-02-03")).toBe("2/3（三）");
  });

  it("時間點依指定時區顯示，24 小時制，只用一般空格", () => {
    const iso = "2026-12-09T07:24:32.000Z";
    expect(zonedDateTime(iso, "Asia/Taipei")).toBe("2026/12/9 15:24");
    expect(zonedDateTime(iso, "Europe/Lisbon")).toBe("2026/12/9 07:24");
    expect(zonedDate(iso, "America/Los_Angeles")).toBe("2026/12/8");
    expect(zonedMonthDayTime(iso, "Asia/Tokyo")).toBe("12/9 16:24");
  });

  it("午夜顯示為 00 點", () => {
    expect(zonedDateTime("2026-12-08T16:05:00.000Z", "Asia/Taipei")).toBe("2026/12/9 00:05");
    expect(zonedTime("2026-12-08T16:05:00.000Z", "Asia/Taipei")).toBe("00:05");
  });

  it("只顯示時分時，依時區換算且補零", () => {
    const iso = "2026-12-09T07:04:32.000Z";
    expect(zonedTime(iso, "Asia/Taipei")).toBe("15:04");
    expect(zonedTime(iso, "Europe/Lisbon")).toBe("07:04");
    expect(zonedTime(iso, "America/Los_Angeles")).toBe("23:04");
  });
});

describe("Google 地圖路線連結", () => {
  const place = (id: string, providerPlaceId: string | null = null) => ({ id, name: `地點 ${id}`, providerPlaceId, verified: providerPlaceId !== null });

  it("跳過沒有地點的項目與連續重複的地點，少於兩個地點不成路線", () => {
    expect(routeStops([place("a"), null, place("a"), place("b"), place("a")]).map((p) => p.id)).toEqual(["a", "b", "a"]);
    expect(routeStops([place("a"), null, place("a")])).toEqual([]);
    expect(routeLink([place("a")])).toBeNull();
  });

  it("超過上限只取前面的地點", () => {
    const many = Array.from({ length: ROUTE_MAX_STOPS + 3 }, (_, i) => place(String(i)));
    expect(routeStops(many)).toHaveLength(ROUTE_MAX_STOPS);
  });

  it("起點、終點、中途點依序組成，已驗證的地點附識別碼", () => {
    const url = new URL(routeLink([place("a", "g-a"), place("b", "g-b"), place("c", "g-c"), place("d")])!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("origin")).toBe("地點 a");
    expect(url.searchParams.get("origin_place_id")).toBe("g-a");
    expect(url.searchParams.get("destination")).toBe("地點 d");
    expect(url.searchParams.has("destination_place_id")).toBe(false);
    expect(url.searchParams.get("waypoints")).toBe("地點 b|地點 c");
    expect(url.searchParams.get("waypoint_place_ids")).toBe("g-b|g-c");
  });

  it("中途點有任何一個沒有識別碼時只用名稱", () => {
    const url = new URL(routeLink([place("a"), place("b", "g-b"), place("c"), place("d")])!);
    expect(url.searchParams.get("waypoints")).toBe("地點 b|地點 c");
    expect(url.searchParams.has("waypoint_place_ids")).toBe(false);
  });

  it("只有兩個地點時直接指定大眾運輸", () => {
    const url = new URL(routeLink([place("a", "g-a"), place("b")])!);
    expect(url.searchParams.get("travelmode")).toBe("transit");
    expect(url.searchParams.get("origin_place_id")).toBe("g-a");
    expect(url.searchParams.has("waypoints")).toBe(false);
  });

  it("有中途點的整天路線不指定交通方式（Google 地圖多站不支援大眾運輸）", () => {
    const url = new URL(routeLink([place("a"), place("b"), place("c")])!);
    expect(url.searchParams.has("travelmode")).toBe(false);
  });

  it("逐段拆開，每段都是指定大眾運輸的兩點路線", () => {
    const legs = transitLegs([place("a", "g-a"), place("b"), place("c", "g-c")]);
    expect(legs.map((leg) => `${leg.from.id}-${leg.to.id}`)).toEqual(["a-b", "b-c"]);
    const second = new URL(legs[1].href);
    expect(second.searchParams.get("origin")).toBe("地點 b");
    expect(second.searchParams.get("destination")).toBe("地點 c");
    expect(second.searchParams.get("destination_place_id")).toBe("g-c");
    expect(second.searchParams.get("travelmode")).toBe("transit");
    expect(second.searchParams.has("waypoints")).toBe(false);
  });
});
