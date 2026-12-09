// 日期的純函式，伺服器與畫面共用（閱覽頁在瀏覽器依當地日期決定今天）。

/** 某個時區今天的日期（YYYY-MM-DD）。 */
export function todayIn(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * 閱覽頁一開始要顯示哪一天：旅途中一律是今天；其他時候是網址指定的那一天（asked），沒有就是第一天。
 * 網址上的日子可能是上次看的（重新整理、手機重開分頁），旅途中進入這一頁就該直接看今天。
 */
export function initialDayDate(dates: readonly string[], today: string, asked?: string | null) {
  if (dates.includes(today)) return today;
  if (asked && dates.includes(asked)) return asked;
  return dates[0] ?? null;
}
