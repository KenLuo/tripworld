import { describe, expect, it } from "vitest";

import { CITY_TIMEZONES } from "./timezone-data";
import { CITY_SUGGESTIONS, guessTimezone, guessTripTimezone, isValidTimezone } from "./timezones";

describe("由城市名稱判斷時區", () => {
  it("中文、英文、大小寫與重音符號都能判斷", () => {
    expect(guessTimezone("里斯本")).toBe("Europe/Lisbon");
    expect(guessTimezone("波爾圖")).toBe("Europe/Lisbon");
    expect(guessTimezone("lisboa")).toBe("Europe/Lisbon");
    expect(guessTimezone("Guimaraes")).toBe("Europe/Lisbon");
    expect(guessTimezone("Guimarães")).toBe("Europe/Lisbon");
    expect(guessTimezone("聖托里尼")).toBe("Europe/Athens");
    expect(guessTimezone("New York")).toBe("America/New_York");
    expect(guessTimezone("廣島")).toBe("Asia/Tokyo");
    expect(guessTimezone("臺北")).toBe("Asia/Taipei");
  });

  it("名稱裡包含已知城市也能判斷；判斷不出來回傳 null", () => {
    expect(guessTimezone("里斯本市區")).toBe("Europe/Lisbon");
    expect(guessTimezone("Porto, Portugal")).toBe("Europe/Lisbon");
    expect(guessTimezone("不存在的小鎮")).toBeNull();
    expect(guessTimezone("  ")).toBeNull();
  });

  it("馬德拉、亞速群島與葡萄牙本土時區不同", () => {
    expect(guessTimezone("豐沙爾")).toBe("Atlantic/Madeira");
    expect(guessTimezone("亞速群島")).toBe("Atlantic/Azores");
  });

  it("行程時區以第一個判斷得出的城市為準", () => {
    expect(guessTripTimezone(["小村莊", "雅典", "里斯本"])).toEqual({ timezone: "Europe/Athens", fromCity: "雅典" });
    expect(guessTripTimezone(["小村莊"])).toBeNull();
  });

  it("對照表裡的時區都是有效的 IANA 時區，城市沒有重複對到不同時區", () => {
    const seen = new Map<string, string>();
    for (const [timezone] of CITY_TIMEZONES) {
      expect(isValidTimezone(timezone), timezone).toBe(true);
    }
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
    for (const city of CITY_SUGGESTIONS) {
      const timezone = guessTimezone(city)!;
      expect(timezone, city).not.toBeNull();
      if (seen.has(city)) expect(seen.get(city)).toBe(timezone);
      seen.set(city, timezone);
    }
  });
});
