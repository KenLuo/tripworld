// 跨多列、資料庫限制式表達不了的規則。行程核心邏輯在寫入前後呼叫。

export type SegmentNights = { nights: number };

/** 各城市段晚數總和必須等於行程總晚數。 */
export function nightsMatchTotal(
  totalNights: number,
  segments: readonly SegmentNights[],
): boolean {
  return segments.reduce((sum, s) => sum + s.nights, 0) === totalNights;
}

/** 每天必須恰有一個主版本。 */
export function hasExactlyOnePrimary(
  variants: readonly { isPrimary: boolean }[],
): boolean {
  return variants.filter((v) => v.isPrimary).length === 1;
}

export const GEO_CACHE_MAX_AGE_DAYS = 30;

/** 座標快取是否已逾期（依地圖服務條款，逾期必須清除）。 */
export function isGeoCacheExpired(fetchedAt: Date, now: Date): boolean {
  const ageMs = now.getTime() - fetchedAt.getTime();
  return ageMs > GEO_CACHE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

/** 由行程起始日與前面各段晚數、段內序號推算某一天的日期（YYYY-MM-DD）。 */
export function dateOfDay(
  tripStartDate: string,
  nightsBeforeSegment: number,
  dayIndex: number,
): string {
  const [y, m, d] = tripStartDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + nightsBeforeSegment + dayIndex));
  return date.toISOString().slice(0, 10);
}
