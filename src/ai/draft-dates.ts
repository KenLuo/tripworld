import type { DraftContent } from "./draft-model";

// 草案的往返日期（由抵達日、晚數與相差天數推算）。畫面與伺服器共用，不碰資料庫。

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export function draftDates(period: Pick<DraftContent["period"], "startDate" | "nights" | "arriveOffset" | "homeOffset">) {
  const returnDate = addDays(period.startDate, period.nights);
  return {
    departDate: addDays(period.startDate, -period.arriveOffset),
    arriveDate: period.startDate,
    returnDate,
    homeDate: addDays(returnDate, period.homeOffset),
  };
}
