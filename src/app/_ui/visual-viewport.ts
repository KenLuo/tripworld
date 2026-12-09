"use client";

import { useEffect, useState } from "react";

// 手機鍵盤彈出時，iPhone（Safari 與 Chrome 都用 WebKit）不會縮小版面的高度，只縮小「看得到的範圍」
// （visualViewport）。貼齊畫面底部的 fixed 視窗因此會被鍵盤蓋住（#70）。
// 這裡把看得到的範圍換算成 fixed 元素的位置與高度，讓視窗跟著鍵盤往上推。

export type VisibleBox = { top: number; height: number };

type ViewportLike = { offsetTop: number; height: number };

/** 看得到的範圍相對於版面的位置與高度；瀏覽器不支援 visualViewport 時用整個視窗。 */
export function visibleBox(viewport: ViewportLike | null | undefined, innerHeight: number): VisibleBox {
  if (!viewport || !(viewport.height > 0)) return { top: 0, height: innerHeight };
  const top = Math.max(0, Math.round(viewport.offsetTop));
  const height = Math.round(Math.min(viewport.height, innerHeight));
  return { top, height };
}

/** 隨鍵盤開關與捲動更新的可見範圍；伺服器端與第一次繪製前為 null（沿用 CSS 的全螢幕）。 */
export function useVisibleBox(): VisibleBox | null {
  const [box, setBox] = useState<VisibleBox | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const update = () => {
      const next = visibleBox(viewport, window.innerHeight);
      setBox((prev) => (prev && prev.top === next.top && prev.height === next.height ? prev : next));
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return box;
}
