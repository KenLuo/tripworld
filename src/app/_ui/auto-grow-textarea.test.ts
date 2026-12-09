import { describe, expect, it } from "vitest";

import { toSingleLine } from "./auto-grow-textarea";

describe("自動長高的單行文字欄", () => {
  it("貼上的換行改成一個空格", () => {
    expect(toSingleLine("4 號出口\n步行 3 分鐘")).toBe("4 號出口 步行 3 分鐘");
    expect(toSingleLine("搭 JR  \r\n  轉巴士")).toBe("搭 JR 轉巴士");
  });

  it("沒有換行的文字原樣保留，包含連續空格", () => {
    expect(toSingleLine("出口  步行")).toBe("出口  步行");
  });
});
