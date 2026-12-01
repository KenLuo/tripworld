import { describe, expect, it } from "vitest";

import { isShortMapsLink, parsePlaceInput } from "./links";

describe("解析地點輸入", () => {
  it("一般文字視為名稱", () => {
    expect(parsePlaceInput("  嚴島神社 ")).toEqual({ type: "text", text: "嚴島神社" });
    expect(parsePlaceInput("https://example.com/a")).toEqual({ type: "text", text: "https://example.com/a" });
  });

  it("地點頁連結取出名稱與座標", () => {
    const parsed = parsePlaceInput("https://www.google.com/maps/place/%E5%9A%B4%E5%B3%B6%E7%A5%9E%E7%A4%BE/@34.2959,132.3198,17z/data=x");
    expect(parsed).toMatchObject({ type: "link", name: "嚴島神社", near: { lat: 34.2959, lng: 132.3198 } });
  });

  it("帶有地點識別碼的連結直接取出識別碼", () => {
    expect(parsePlaceInput("https://www.google.com/maps/search/?api=1&query=Belem&query_place_id=ChIJabc")).toMatchObject({
      providerPlaceId: "ChIJabc",
      name: "Belem",
    });
    expect(parsePlaceInput("https://maps.google.com/?q=place_id:ChIJxyz")).toMatchObject({ providerPlaceId: "ChIJxyz" });
  });

  it("辨認短網址", () => {
    expect(isShortMapsLink("https://maps.app.goo.gl/AbC123")).toBe(true);
    expect(isShortMapsLink("嚴島神社")).toBe(false);
  });
});
