import { addDays } from "@/bookings/arrangement";

// 天氣預報涵蓋的日子：今天起七天（含今天，行程的時區）。畫面與伺服器共用，不含任何伺服器程式。
export const FORECAST_DAYS = 7;

export function forecastWindow(today: string, days = FORECAST_DAYS) {
  return { from: today, to: addDays(today, days - 1) };
}

export function inForecastWindow(date: string, today: string) {
  const { from, to } = forecastWindow(today);
  return date >= from && date <= to;
}
