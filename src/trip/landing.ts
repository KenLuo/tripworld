import type { TripSummary } from "./read";

/**
 * 登入後的第一頁：今天正在旅途中的行程直接開閱覽頁（打開時就停在今天），
 * 沒有就到行程列表。列表已依出發日排序，同時有多趟時取排在最前面的一趟。
 */
export function landingPath(trips: Pick<TripSummary, "id" | "traveling">[]): string {
  const current = trips.find((trip) => trip.traveling);
  return current ? `/trips/${current.id}/view` : "/trips";
}
