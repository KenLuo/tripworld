import { describe, expect, it } from "vitest";

import { sortByDeparture } from "./trip-order";

const trip = (title: string, startDate: string, ended: boolean) => ({ title, startDate, ended });

describe("行程列表排序", () => {
  it("還沒出發的行程依出發日由近到遠，排在已結束的行程前面", () => {
    const sorted = sortByDeparture([
      trip("去年廣島", "2025-11-01", true),
      trip("明年夏天", "2027-07-01", false),
      trip("葡萄牙", "2027-02-03", false),
      trip("今年曼谷", "2026-03-10", true),
    ]);
    expect(sorted.map((t) => t.title)).toEqual(["葡萄牙", "明年夏天", "今年曼谷", "去年廣島"]);
  });

  it("旅途中的行程排在最前面", () => {
    const sorted = sortByDeparture([trip("下個月", "2027-01-10", false), trip("旅途中", "2026-12-05", false)]);
    expect(sorted.map((t) => t.title)).toEqual(["旅途中", "下個月"]);
  });

  it("不改動原本的陣列", () => {
    const list = [trip("B", "2027-02-01", false), trip("A", "2027-01-01", false)];
    sortByDeparture(list);
    expect(list.map((t) => t.title)).toEqual(["B", "A"]);
  });
});
