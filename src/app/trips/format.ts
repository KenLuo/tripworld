import { formatTokens, formatUsd, totalTokens } from "@/ai/pricing";

import type { Arrival } from "@/db/json-types";
import { dateOfDay } from "@/db/rules";

// 畫面顯示用的純函式，伺服器與瀏覽器共用。

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 2027-02-03 → 2/3（三） */
export function shortDate(isoDate: string) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}/${d}（${WEEKDAYS[weekday]}）`;
}

/**
 * 時間點在某個時區的日期與時間的各部分（數字）。
 * 只取 Intl 算出的數字、自己組字串：Node 與瀏覽器內建的語系資料不同版本，
 * 例如 toLocaleString("zh-TW") 在 Node 用細空格（U+2009）、Chromium 用一般空格，伺服器繪製與瀏覽器對不上。
 */
function zonedParts(iso: string, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/** 2026-12-09T07:24:32Z（Asia/Taipei）→ 2026/12/9 15:24。伺服器與瀏覽器結果一致。 */
export function zonedDateTime(iso: string, timezone: string) {
  const p = zonedParts(iso, timezone);
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

/** 2026-12-09T07:24:32Z（Asia/Taipei）→ 2026/12/9。 */
export function zonedDate(iso: string, timezone: string) {
  const p = zonedParts(iso, timezone);
  return `${p.year}/${p.month}/${p.day}`;
}

/** 2026-12-09T07:24:32Z（Asia/Taipei）→ 12/9 15:24（省略年份）。 */
export function zonedMonthDayTime(iso: string, timezone: string) {
  const p = zonedParts(iso, timezone);
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

/** 2026-12-09T07:24:32Z（Asia/Taipei）→ 15:24（只有時分，24 小時制）。 */
export function zonedTime(iso: string, timezone: string) {
  const p = zonedParts(iso, timezone);
  return `${p.hour}:${p.minute}`;
}

/** 依出發日與各段晚數推算每段的入住日與退房日。 */
export function segmentDates(startDate: string, nights: readonly number[]) {
  let before = 0;
  return nights.map((n) => {
    const range = { checkIn: dateOfDay(startDate, before, 0), checkOut: dateOfDay(startDate, before + n, 0) };
    before += n;
    return range;
  });
}

const MODE_LABELS: Record<string, string> = {
  walk: "步行",
  metro: "地鐵",
  train: "火車",
  bus: "巴士",
  tram: "路面電車",
  taxi: "計程車",
  rideshare: "叫車",
  car: "開車",
  ferry: "渡輪",
  ropeway: "纜車",
  flight: "飛機",
  other: "其他",
};

export const TRANSIT_MODE_LABELS = MODE_LABELS;

/**
 * 抵達方式的一行摘要：飛機 → 巴士（廣島車站）→ 火車（宮島口）。
 * 有交通路線時以路線名稱代替交通方式：BTS Sukhumvit 線（N3 Victory Monument）。
 */
export function describeArrival(
  arrival: Arrival | null | undefined,
  lines: Record<string, { name: string }> = {},
) {
  if (!arrival) return null;
  const legs = arrival.legs.map((leg) => {
    const line = leg.lineId ? lines[leg.lineId]?.name : undefined;
    const mode = MODE_LABELS[leg.mode] ?? leg.mode;
    const label = line && leg.mode !== "walk" ? line : line ? `${mode}・${line}` : mode;
    const stations = [leg.fromStation, leg.toStation].filter(Boolean).join(" → ");
    return stations ? `${label}（${stations}）` : label;
  });
  return [legs.join(" → "), arrival.note].filter(Boolean).join("；");
}

/** AI 用量的顯示文字：「12,345 tokens・約 $0.0123」。 */
export function usageText(usage: { inputTokens: number; outputTokens: number; cacheWriteTokens: number; cacheReadTokens: number; costUsd: number }) {
  return `${formatTokens(totalTokens(usage))} tokens・約 ${formatUsd(usage.costUsd)}`;
}

/** Google 地圖連結：已驗證的地點附上識別碼，其餘以名稱搜尋。 */
export function mapsLink(place: { name: string; providerPlaceId: string | null; verified: boolean }) {
  const base = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.name)}`;
  return place.verified && place.providerPlaceId ? `${base}&query_place_id=${encodeURIComponent(place.providerPlaceId)}` : base;
}

/**
 * 看實景照片的連結：開啟 Google 地圖上這個地點的頁面（照片在頁面最上方）。
 * Google 沒有公開直達「相片」分頁的網址格式，已驗證的地點以識別碼開啟，未驗證的以名稱搜尋。
 * 連結不保存，每次顯示時組成（地圖服務條款）。
 */
export function photosLink(place: { name: string; providerPlaceId: string | null; verified: boolean }) {
  return place.verified && place.providerPlaceId
    ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(place.providerPlaceId)}`
    : mapsLink(place);
}
