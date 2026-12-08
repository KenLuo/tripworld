// 一鍵排每日行程的拆批規則。純函式，伺服器與畫面共用（畫面用來預估要排幾批）。

/** 一次 AI 最多排幾天；更長的城市段拆成幾批。 */
export const MAX_DAYS_PER_PART = 7;

/** 把 n 天平均拆成每批不超過 MAX_DAYS_PER_PART 天（例如 12 天拆成 6、6）。最後一批排到這一段最後一天。 */
export function splitDays(days: number): { dayFrom: number; dayCount: number | null }[] {
  const parts = Math.max(1, Math.ceil(days / MAX_DAYS_PER_PART));
  const base = Math.floor(days / parts);
  const extra = days % parts;
  const result: { dayFrom: number; dayCount: number | null }[] = [];
  let from = 0;
  for (let i = 0; i < parts; i++) {
    const count = base + (i < extra ? 1 : 0);
    result.push({ dayFrom: from, dayCount: i === parts - 1 ? null : count });
    from += count;
  }
  return result;
}
