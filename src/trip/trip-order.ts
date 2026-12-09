// 行程列表的排列順序（純函式，方便測試）。

export type OrderableTrip = {
  startDate: string;
  /** 依行程時區，最後一天已經過去。 */
  ended: boolean;
};

/**
 * 依出發日由近到遠排列：
 * 旅途中與還沒出發的行程在前，出發日越近越前面；
 * 已經結束的行程在後，越晚結束的（最近去的）越前面。
 */
export function sortByDeparture<T extends OrderableTrip>(trips: readonly T[]): T[] {
  return [...trips].sort((a, b) => {
    if (a.ended !== b.ended) return a.ended ? 1 : -1;
    return a.ended ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate);
  });
}
