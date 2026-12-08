import { describe, expect, it } from "vitest";

import { splitLinks } from "./linked-text";

describe("文字中的網址", () => {
  it("把網址切出來，尾端的標點不算在網址裡", () => {
    expect(splitLinks("官網 https://www.torrebelem.gov.pt/，週一休。")).toEqual([
      { text: "官網 " },
      { url: "https://www.torrebelem.gov.pt/" },
      { text: "，週一休。" },
    ]);
    expect(splitLinks("見 (https://example.com/a?b=1).")).toEqual([{ text: "見 (" }, { url: "https://example.com/a?b=1" }, { text: ")." }]);
  });

  it("沒有網址或不是 http 開頭的不變", () => {
    expect(splitLinks("步行約 10 分鐘")).toEqual([{ text: "步行約 10 分鐘" }]);
    expect(splitLinks("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)" }]);
  });
});
