import { describe, expect, it } from "vitest";

import { landingPath } from "./landing";

describe("登入後的第一頁", () => {
  it("沒有行程時到行程列表", () => {
    expect(landingPath([])).toBe("/trips");
  });

  it("今天不在任何行程的日期內時到行程列表", () => {
    expect(landingPath([{ id: "a", traveling: false }, { id: "b", traveling: false }])).toBe("/trips");
  });

  it("今天在某趟行程的日期內時直接開那趟的閱覽頁", () => {
    expect(landingPath([{ id: "a", traveling: false }, { id: "b", traveling: true }])).toBe("/trips/b/view");
  });

  it("同時有多趟旅途中的行程時取排在最前面的一趟", () => {
    expect(landingPath([{ id: "a", traveling: true }, { id: "b", traveling: true }])).toBe("/trips/a/view");
  });
});
