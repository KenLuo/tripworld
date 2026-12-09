import { describe, expect, it } from "vitest";

import { logoSeason, logoSvg } from "./logo-art";

describe("logoSeason", () => {
  it("依台灣當地日期決定季節", () => {
    expect(logoSeason(new Date("2026-12-09T04:00:00Z"))).toBe("winter");
    expect(logoSeason(new Date("2027-04-10T04:00:00Z"))).toBe("spring");
    expect(logoSeason(new Date("2027-07-10T04:00:00Z"))).toBe("summer");
    expect(logoSeason(new Date("2027-10-10T04:00:00Z"))).toBe("autumn");
  });

  it("換季以台灣午夜為界，不是 UTC", () => {
    // UTC 2/28 16:30 是台灣 3/1 00:30
    expect(logoSeason(new Date("2027-02-28T16:30:00Z"))).toBe("spring");
    expect(logoSeason(new Date("2027-02-28T15:30:00Z"))).toBe("winter");
  });
});

describe("logoSvg", () => {
  it("四季配色不同", () => {
    const fills = (["spring", "summer", "autumn", "winter"] as const).map(
      (s) => logoSvg(s).match(/<rect [^>]*fill="([^"]+)"/)?.[1],
    );
    expect(new Set(fills).size).toBe(4);
  });

  it("滿版時不留圓角，一般版有圓角", () => {
    expect(logoSvg("winter", { fullBleed: true })).toContain('rx="0"');
    expect(logoSvg("winter")).toContain('rx="15"');
    expect(logoSvg("winter", { compact: true })).toContain('rx="14"');
  });

  it("maskable 版滿版並把圖形縮進中央安全範圍", () => {
    const svg = logoSvg("summer", { maskable: true });
    expect(svg).toContain('rx="0"');
    expect(svg).toContain("scale(0.8)");
  });
});
