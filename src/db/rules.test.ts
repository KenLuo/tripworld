import { describe, expect, it } from "vitest";

import {
  dateOfDay,
  hasExactlyOnePrimary,
  isGeoCacheExpired,
  nightsMatchTotal,
} from "./rules";

describe("nightsMatchTotal", () => {
  it("各段晚數總和等於總晚數時通過", () => {
    // 廣島行程：宮島 1 晚、廣島市區 4 晚，共 5 晚
    expect(nightsMatchTotal(5, [{ nights: 1 }, { nights: 4 }])).toBe(true);
  });

  it("總和不符時不通過", () => {
    expect(nightsMatchTotal(5, [{ nights: 1 }, { nights: 3 }])).toBe(false);
    expect(nightsMatchTotal(5, [{ nights: 2 }, { nights: 4 }])).toBe(false);
  });

  it("沒有任何城市段時不通過", () => {
    expect(nightsMatchTotal(5, [])).toBe(false);
  });
});

describe("hasExactlyOnePrimary", () => {
  it("恰有一個主版本時通過", () => {
    expect(hasExactlyOnePrimary([{ isPrimary: true }, { isPrimary: false }])).toBe(true);
  });

  it("沒有或超過一個主版本時不通過", () => {
    expect(hasExactlyOnePrimary([{ isPrimary: false }])).toBe(false);
    expect(hasExactlyOnePrimary([{ isPrimary: true }, { isPrimary: true }])).toBe(false);
    expect(hasExactlyOnePrimary([])).toBe(false);
  });
});

describe("isGeoCacheExpired", () => {
  const fetchedAt = new Date("2026-11-01T00:00:00Z");

  it("30 天內未逾期", () => {
    expect(isGeoCacheExpired(fetchedAt, new Date("2026-12-01T00:00:00Z"))).toBe(false);
  });

  it("超過 30 天即逾期", () => {
    expect(isGeoCacheExpired(fetchedAt, new Date("2026-12-01T00:00:01Z"))).toBe(true);
  });
});

describe("dateOfDay", () => {
  it("由起始日、前面各段晚數與段內序號推算日期", () => {
    // 廣島行程 6/4 出發：宮島段第 0 天是 6/4；廣島段（前面 1 晚）第 0 天是 6/5
    expect(dateOfDay("2026-06-04", 0, 0)).toBe("2026-06-04");
    expect(dateOfDay("2026-06-04", 1, 0)).toBe("2026-06-05");
    expect(dateOfDay("2026-06-04", 1, 4)).toBe("2026-06-09");
  });

  it("跨月與跨年正確", () => {
    expect(dateOfDay("2027-01-30", 3, 0)).toBe("2027-02-02");
    expect(dateOfDay("2026-12-30", 0, 3)).toBe("2027-01-02");
  });
});
