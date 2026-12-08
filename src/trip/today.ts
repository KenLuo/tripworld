// 日期的純函式，伺服器與畫面共用（閱覽頁在瀏覽器依當地日期決定今天）。

/** 某個時區今天的日期（YYYY-MM-DD）。 */
export function todayIn(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** 閱覽頁一開始要顯示哪一天：旅途中是今天，其他時候是第一天。 */
export function initialDayDate(dates: readonly string[], today: string) {
  return dates.includes(today) ? today : (dates[0] ?? null);
}
