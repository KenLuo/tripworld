import { describe, expect, it } from "vitest";

import { hiroshima } from "@/seed/hiroshima";

import { groupByPeriod, periodOf, RECORD_PERIODS, timeLabel } from "./periods";

describe("每日畫面的時段分組", () => {
  it("時段與三餐歸入對應時段；鐘點依時間歸入", () => {
    expect(periodOf({ type: "slot", slot: "breakfast" })).toBe("morning");
    expect(periodOf({ type: "slot", slot: "dinner" })).toBe("evening");
    expect(periodOf({ type: "clock", start: "06:30" })).toBe("morning");
    expect(periodOf({ type: "clock", start: "11:35" })).toBe("noon");
    expect(periodOf({ type: "clock", start: "17:30" })).toBe("evening");
    expect(periodOf({ type: "clock", start: "19:00" })).toBe("night");
    expect(periodOf(null)).toBe("anytime");
  });

  it("時間的顯示：鐘點照寫、時段用中文", () => {
    expect(timeLabel({ type: "clock", start: "07:15" })).toBe("07:15");
    expect(timeLabel({ type: "clock", start: "17:30", end: "18:00" })).toBe("17:30–18:00");
    expect(timeLabel({ type: "slot", slot: "dinner" })).toBe("晚餐");
    // 分組畫面裡，時段與分組標題重複時不顯示，三餐照樣顯示。
    expect(timeLabel({ type: "slot", slot: "morning" }, true)).toBeNull();
    expect(timeLabel({ type: "slot", slot: "dinner" }, true)).toBe("晚餐");
    expect(timeLabel({ type: "clock", start: "07:15" }, true)).toBe("07:15");
  });

  it("指定要列出的時段沒有項目也列出，其他空時段仍省略，順序依時段", () => {
    const items = [
      { title: "晚餐", time: { type: "slot", slot: "dinner" } as const, order: 0 },
      { title: "提醒", time: null, order: 1 },
    ];
    const grouped = groupByPeriod(items, RECORD_PERIODS);
    expect(grouped.map((g) => [g.period, g.items.length])).toEqual([
      ["morning", 0],
      ["noon", 0],
      ["afternoon", 0],
      ["evening", 1],
      ["night", 0],
      ["anytime", 1],
    ]);
    expect(groupByPeriod(items).map((g) => g.period)).toEqual(["evening", "anytime"]);
  });

  it("廣島六天依時段分組後，項目順序與原檔相同", () => {
    const days = hiroshima.segments.flatMap((s) => s.days);
    for (const day of days) {
      const items = day.primary.items.map((item, order) => ({ ...item, time: item.time, order }));
      const grouped = groupByPeriod(items).flatMap((g) => g.items.map((i) => i.title));
      expect(grouped).toEqual(items.map((i) => i.title));
    }
  });
});
