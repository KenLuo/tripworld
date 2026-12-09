import { describe, expect, it } from "vitest";

import { visibleBox } from "./visual-viewport";

describe("visibleBox", () => {
  it("不支援 visualViewport 時用整個視窗", () => {
    expect(visibleBox(null, 812)).toEqual({ top: 0, height: 812 });
    expect(visibleBox(undefined, 812)).toEqual({ top: 0, height: 812 });
  });

  it("鍵盤彈出時高度縮成看得到的範圍，視窗跟著往上推", () => {
    expect(visibleBox({ offsetTop: 0, height: 472.4 }, 812)).toEqual({ top: 0, height: 472 });
  });

  it("畫面被捲動時位置跟著看得到的範圍", () => {
    expect(visibleBox({ offsetTop: 120.6, height: 470 }, 812)).toEqual({ top: 121, height: 470 });
  });

  it("負的位移與超出視窗的高度都收斂到視窗內", () => {
    expect(visibleBox({ offsetTop: -30, height: 900 }, 812)).toEqual({ top: 0, height: 812 });
  });

  it("高度為 0 時視為無效，用整個視窗", () => {
    expect(visibleBox({ offsetTop: 0, height: 0 }, 812)).toEqual({ top: 0, height: 812 });
  });
});
