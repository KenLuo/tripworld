// 往返日期：離家日 = 第一晚 − 抵達所需天數；搭回程日 = 第一晚 + 總晚數；回到家日 = 搭回程日 + 回程所需天數。

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export function tripTravelDates(trip: { startDate: string; totalNights: number; arriveOffsetDays: number; homeOffsetDays: number }) {
  const returnDate = addDays(trip.startDate, trip.totalNights);
  return {
    departDate: addDays(trip.startDate, -trip.arriveOffsetDays),
    arriveDate: trip.startDate,
    returnDate,
    homeDate: addDays(returnDate, trip.homeOffsetDays),
  };
}
