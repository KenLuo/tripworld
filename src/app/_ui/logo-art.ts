// TripWorld 標誌的圖形：從家出發（大圓點），經過每天的停留點，抵達目的地（地圖標記）。
// 四季共用同一個骨架，只換配色並在左上角加上季節小圖案（春櫻、夏日、秋葉、冬雪）。
// 頂端列、首頁與網站圖示（src/app/brand/）都由這裡產生，是標誌的唯一來源。

import { seasonOf, type Season } from "./season";

type Palette = {
  bg: string; // 底色
  route: string; // 路線與出發點
  pin: string; // 目的地標記
  motif: string; // 季節小圖案
  motifCore: string; // 小圖案的花心、日心等點綴
};

const PALETTES: Record<Season, Palette> = {
  spring: { bg: "#b0566e", route: "#fdf1f3", pin: "#ffd3dd", motif: "#ffe6ec", motifCore: "#f2a33c" },
  summer: { bg: "#1f6b78", route: "#ecf6f6", pin: "#ffc857", motif: "#ffc857", motifCore: "#ffe39a" },
  autumn: { bg: "#9a5524", route: "#fbf0e3", pin: "#f6c177", motif: "#f39a4c", motifCore: "#f39a4c" },
  winter: { bg: "#3f5577", route: "#d9e1ee", pin: "#f4b6a6", motif: "#ffffff", motifCore: "#ffffff" },
};

export type LogoVariant = {
  /** 小尺寸（約 32px 以下）用的簡化版：點更少更大、標記放大。 */
  compact?: boolean;
  /** 滿版不留圓角（給 iOS 主畫面圖示，由系統自行裁切）。 */
  fullBleed?: boolean;
  /** 滿版且圖形縮到中央 80%，給 Android 自行裁切形狀的主畫面圖示（maskable）。 */
  maskable?: boolean;
};

/** 依日期（YYYY-MM-DD）決定標誌用的季節，以台灣當地日期為準。 */
export function logoSeason(now: Date = new Date()): Season {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return seasonOf(iso);
}

// 季節小圖案，畫在 (cx, cy) 附近、約 s 單位見方的範圍內。
function motif(season: Season, p: Palette, cx: number, cy: number, s: number) {
  const r = (n: number) => +(n * s).toFixed(2);
  switch (season) {
    case "spring": {
      // 五瓣櫻花
      const petals = Array.from({ length: 5 }, (_, i) => {
        const a = (-90 + i * 72) * (Math.PI / 180);
        return `<circle cx="${(cx + Math.cos(a) * r(0.27)).toFixed(2)}" cy="${(cy + Math.sin(a) * r(0.27)).toFixed(2)}" r="${r(0.22)}" fill="${p.motif}"/>`;
      }).join("");
      return `${petals}<circle cx="${cx}" cy="${cy}" r="${r(0.12)}" fill="${p.motifCore}"/>`;
    }
    case "summer": {
      // 太陽：圓心加八道光芒
      const rays = Array.from({ length: 8 }, (_, i) => {
        const a = i * 45 * (Math.PI / 180);
        const x1 = cx + Math.cos(a) * r(0.36);
        const y1 = cy + Math.sin(a) * r(0.36);
        const x2 = cx + Math.cos(a) * r(0.5);
        const y2 = cy + Math.sin(a) * r(0.5);
        return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`;
      }).join("");
      return `<g stroke="${p.motif}" stroke-width="${r(0.1)}" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r(0.24)}" fill="${p.motif}"/>`;
    }
    case "autumn": {
      // 一片葉子加葉脈
      const h = r(0.5);
      const w = r(0.3);
      return (
        `<g transform="rotate(-40 ${cx} ${cy})">` +
        `<path d="M${cx} ${cy - h}C${cx + w} ${cy - h * 0.45} ${cx + w} ${cy + h * 0.45} ${cx} ${cy + h * 0.75}C${cx - w} ${cy + h * 0.45} ${cx - w} ${cy - h * 0.45} ${cx} ${cy - h}z" fill="${p.motif}"/>` +
        `<path d="M${cx} ${cy - h * 0.6}V${cy + h}" stroke="${p.bg}" stroke-width="${r(0.07)}" stroke-linecap="round" fill="none"/>` +
        `</g>`
      );
    }
    case "winter": {
      // 六角雪花
      const arms = Array.from({ length: 3 }, (_, i) => {
        const a = i * 60 * (Math.PI / 180) + Math.PI / 2;
        const dx = Math.cos(a) * r(0.46);
        const dy = Math.sin(a) * r(0.46);
        return `<line x1="${(cx - dx).toFixed(2)}" y1="${(cy - dy).toFixed(2)}" x2="${(cx + dx).toFixed(2)}" y2="${(cy + dy).toFixed(2)}"/>`;
      }).join("");
      return `<g stroke="${p.motif}" stroke-width="${r(0.1)}" stroke-linecap="round">${arms}</g><circle cx="${cx}" cy="${cy}" r="${r(0.1)}" fill="${p.motifCore}"/>`;
    }
  }
}

/** 產生標誌的 SVG 字串（viewBox 64×64）。 */
export function logoSvg(season: Season, { compact = false, fullBleed = false, maskable = false }: LogoVariant = {}) {
  const p = PALETTES[season];
  const rx = fullBleed || maskable ? 0 : compact ? 14 : 15;
  const body = compact
    ? `<path d="M14 50 C 28 50, 30 40, 24 37" fill="none" stroke="${p.route}" stroke-width="5" stroke-linecap="round" stroke-dasharray="0.01 10"/>` +
      `<circle cx="14" cy="50" r="6" fill="${p.route}"/>` +
      `<path d="M42 6c-8.6 0-15 6.4-15 14.5 0 10.5 15 23 15 23s15-12.5 15-23C57 12.4 50.6 6 42 6z" fill="${p.pin}"/>` +
      `<circle cx="42" cy="20.5" r="5.4" fill="${p.bg}"/>` +
      motif(season, p, 14.5, 15.5, 17)
    : `<path d="M13.5 50.5 C 22 50.5, 21 41, 28.5 41 S 33 47, 39.5 43.5" fill="none" stroke="${p.route}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0.01 7.2"/>` +
      `<circle cx="13.5" cy="50.5" r="4.6" fill="${p.route}"/>` +
      `<path d="M45 9c-7.2 0-12.5 5.4-12.5 12.2 0 8.8 12.5 19.3 12.5 19.3s12.5-10.5 12.5-19.3C57.5 14.4 52.2 9 45 9z" fill="${p.pin}"/>` +
      `<circle cx="45" cy="21.4" r="4.6" fill="${p.bg}"/>` +
      motif(season, p, 17, 17.5, 16);
  const content = maskable ? `<g transform="translate(6.4 6.4) scale(0.8)">${body}</g>` : body;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="100%" height="100%"><rect width="64" height="64" rx="${rx}" fill="${p.bg}"/>${content}</svg>`;
}
