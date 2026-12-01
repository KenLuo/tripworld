import { describe, expect, it } from "vitest";

import { airportFromHeaders, airportLabel, nearestAirport } from "./airports";
import { englishCityName } from "./timezones";

describe("出發地機場", () => {
  it("台灣一律桃園；其他地方找最近的機場；判斷不出來用桃園", () => {
    expect(nearestAirport({ country: "TW", lat: 22.6, lng: 120.3 })).toBe("TPE");
    expect(nearestAirport({ country: "JP", lat: 35.7, lng: 139.7 })).toBe("HND");
    expect(nearestAirport({ country: "PT", lat: 38.7, lng: -9.1 })).toBe("LIS");
    expect(nearestAirport({})).toBe("TPE");
    expect(nearestAirport({ country: "US", lat: Number.NaN, lng: 1 })).toBe("TPE");
  });

  it("從 Vercel 的連線位置標頭推定；沒有標頭時用桃園", () => {
    expect(airportFromHeaders(new Headers({ "x-vercel-ip-country": "TW" }))).toBe("TPE");
    expect(airportFromHeaders(new Headers({ "x-vercel-ip-country": "SG", "x-vercel-ip-latitude": "1.3", "x-vercel-ip-longitude": "103.8" }))).toBe("SIN");
    expect(airportFromHeaders(new Headers())).toBe("TPE");
    expect(airportLabel("TPE")).toBe("台北（TPE）");
  });
});

describe("城市的英文名稱", () => {
  it("從對照表取第一個英文別名", () => {
    expect(englishCityName("里斯本")).toBe("Lisbon");
    expect(englishCityName("波爾圖")).toBe("Porto");
    expect(englishCityName("Athens")).toBe("Athens");
    expect(englishCityName("不存在的城市")).toBeNull();
  });
});
