import { describe, expect, it } from "vitest";

import { shortDate, zonedDate, zonedDateTime, zonedMonthDayTime, zonedTime } from "./format";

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
