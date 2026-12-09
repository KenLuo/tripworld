import { clock, type DaySeed, type ItemSeed, type PlaceSeed, slot, type TripSeed } from "./types";

// 長行程的測試資料（T22）：與驗收旅行同規模（26 天、25 晚、6 個城市段、約 130 個項目、60 張景點卡），
// 用來檢查手機上的切換與捲動。內容是程式產生的假資料，不是實際行程；不列入「加入範例行程」。

const CITIES = [
  { key: "lisbon", name: "里斯本", local: "Lisboa", nights: 6 },
  { key: "sintra", name: "辛特拉", local: "Sintra", nights: 2 },
  { key: "porto", name: "波多", local: "Porto", nights: 6 },
  { key: "coimbra", name: "科英布拉", local: "Coimbra", nights: 3 },
  { key: "evora", name: "艾芙拉", local: "Évora", nights: 3 },
  { key: "lagos", name: "拉各斯", local: "Lagos", nights: 5 },
] as const;

const CARDS_PER_CITY = 10;

export function longTripSeed(): TripSeed {
  const places: Record<string, PlaceSeed> = {};
  for (const city of CITIES) {
    places[city.key] = { kind: "city", name: city.name, localName: city.local, countryCode: "PT" };
    for (let i = 1; i <= CARDS_PER_CITY; i++) {
      places[`${city.key}-${i}`] = { kind: "sight", name: `${city.name}景點${i}`, localName: `${city.local} ${i}`, countryCode: "PT" };
    }
  }

  const segments = CITIES.map((city, segmentIndex) => {
    const dayCount = city.nights + (segmentIndex === CITIES.length - 1 ? 1 : 0);
    const days: DaySeed[] = Array.from({ length: dayCount }, (_, dayIndex) => {
      const sight = (n: number) => `${city.key}-${((dayIndex * 2 + n) % CARDS_PER_CITY) + 1}`;
      const items: ItemSeed[] = [
        { kind: "sight", title: `${city.name}第 ${dayIndex + 1} 天・上午景點`, time: slot("morning"), place: sight(0), isKey: dayIndex === 0 },
        { kind: "meal", title: `${city.name}第 ${dayIndex + 1} 天・午餐`, time: clock("12:30") },
        { kind: "sight", title: `${city.name}第 ${dayIndex + 1} 天・下午景點`, time: slot("afternoon"), place: sight(1) },
        { kind: "shopping", title: `${city.name}第 ${dayIndex + 1} 天・散步與購物`, time: slot("evening") },
        { kind: "meal", title: `${city.name}第 ${dayIndex + 1} 天・晚餐`, time: clock("19:30") },
      ];
      return {
        primary: { title: `${city.name}・第 ${dayIndex + 1} 天`, summary: `${city.name}的第 ${dayIndex + 1} 天，步調放慢。`, items },
        ...(dayIndex === 1 ? { alternatives: [{ label: "備案：下雨", condition: "下雨", items: [items[1]] }] } : {}),
      };
    });
    return { city: city.key, nights: city.nights, days };
  });

  return {
    key: "long-trip",
    trip: { title: "葡萄牙長途測試", subtitle: "26 天", startDate: "2027-02-04", timezone: "Europe/Lisbon", status: "planning" },
    places,
    segments,
    cards: CITIES.flatMap((city) =>
      Array.from({ length: CARDS_PER_CITY }, (_, i) => ({
        place: `${city.key}-${i + 1}`,
        area: city.name,
        isMustSee: i === 0,
        blurb: `${city.name}的第 ${i + 1} 個景點。`,
        sections: [{ label: "介紹", body: `${city.name}景點${i + 1}的介紹。` }],
        tips: ["早點到人比較少。"],
      })),
    ),
  };
}
