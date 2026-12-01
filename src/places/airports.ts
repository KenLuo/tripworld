// 出發地機場：常用的國際機場（人工整理，座標取到小數一位即可，只用來找最近的機場）。
// 預設值：台灣一律桃園；其他地區依連線位置找最近的機場；判斷不出來時用桃園。

export type Airport = { code: string; name: string; city: string; country: string; lat: number; lng: number };

export const AIRPORTS: readonly Airport[] = [
  { code: "TPE", name: "桃園國際機場", city: "台北", country: "TW", lat: 25.1, lng: 121.2 },
  { code: "TSA", name: "台北松山機場", city: "台北", country: "TW", lat: 25.1, lng: 121.6 },
  { code: "KHH", name: "高雄國際機場", city: "高雄", country: "TW", lat: 22.6, lng: 120.4 },
  { code: "RMQ", name: "台中國際機場", city: "台中", country: "TW", lat: 24.3, lng: 120.6 },
  { code: "HKG", name: "香港國際機場", city: "香港", country: "HK", lat: 22.3, lng: 113.9 },
  { code: "MFM", name: "澳門國際機場", city: "澳門", country: "MO", lat: 22.1, lng: 113.6 },
  { code: "PVG", name: "上海浦東國際機場", city: "上海", country: "CN", lat: 31.1, lng: 121.8 },
  { code: "PEK", name: "北京首都國際機場", city: "北京", country: "CN", lat: 40.1, lng: 116.6 },
  { code: "CAN", name: "廣州白雲國際機場", city: "廣州", country: "CN", lat: 23.4, lng: 113.3 },
  { code: "NRT", name: "成田國際機場", city: "東京", country: "JP", lat: 35.8, lng: 140.4 },
  { code: "HND", name: "羽田機場", city: "東京", country: "JP", lat: 35.5, lng: 139.8 },
  { code: "KIX", name: "關西國際機場", city: "大阪", country: "JP", lat: 34.4, lng: 135.2 },
  { code: "NGO", name: "中部國際機場", city: "名古屋", country: "JP", lat: 34.9, lng: 136.8 },
  { code: "FUK", name: "福岡機場", city: "福岡", country: "JP", lat: 33.6, lng: 130.5 },
  { code: "CTS", name: "新千歲機場", city: "札幌", country: "JP", lat: 42.8, lng: 141.7 },
  { code: "OKA", name: "那霸機場", city: "沖繩", country: "JP", lat: 26.2, lng: 127.6 },
  { code: "ICN", name: "仁川國際機場", city: "首爾", country: "KR", lat: 37.5, lng: 126.4 },
  { code: "PUS", name: "金海國際機場", city: "釜山", country: "KR", lat: 35.2, lng: 128.9 },
  { code: "MNL", name: "馬尼拉國際機場", city: "馬尼拉", country: "PH", lat: 14.5, lng: 121.0 },
  { code: "BKK", name: "蘇凡納布機場", city: "曼谷", country: "TH", lat: 13.7, lng: 100.7 },
  { code: "SGN", name: "新山一國際機場", city: "胡志明市", country: "VN", lat: 10.8, lng: 106.7 },
  { code: "HAN", name: "內排國際機場", city: "河內", country: "VN", lat: 21.2, lng: 105.8 },
  { code: "KUL", name: "吉隆坡國際機場", city: "吉隆坡", country: "MY", lat: 2.7, lng: 101.7 },
  { code: "SIN", name: "新加坡樟宜機場", city: "新加坡", country: "SG", lat: 1.4, lng: 104.0 },
  { code: "CGK", name: "蘇加諾－哈達國際機場", city: "雅加達", country: "ID", lat: -6.1, lng: 106.7 },
  { code: "DPS", name: "峇里島國際機場", city: "峇里島", country: "ID", lat: -8.7, lng: 115.2 },
  { code: "DEL", name: "德里國際機場", city: "德里", country: "IN", lat: 28.6, lng: 77.1 },
  { code: "DXB", name: "杜拜國際機場", city: "杜拜", country: "AE", lat: 25.3, lng: 55.4 },
  { code: "DOH", name: "哈馬德國際機場", city: "杜哈", country: "QA", lat: 25.3, lng: 51.6 },
  { code: "IST", name: "伊斯坦堡機場", city: "伊斯坦堡", country: "TR", lat: 41.3, lng: 28.8 },
  { code: "SYD", name: "雪梨機場", city: "雪梨", country: "AU", lat: -33.9, lng: 151.2 },
  { code: "MEL", name: "墨爾本機場", city: "墨爾本", country: "AU", lat: -37.7, lng: 144.8 },
  { code: "BNE", name: "布里斯本機場", city: "布里斯本", country: "AU", lat: -27.4, lng: 153.1 },
  { code: "AKL", name: "奧克蘭機場", city: "奧克蘭", country: "NZ", lat: -37.0, lng: 174.8 },
  { code: "LHR", name: "倫敦希斯洛機場", city: "倫敦", country: "GB", lat: 51.5, lng: -0.5 },
  { code: "CDG", name: "巴黎戴高樂機場", city: "巴黎", country: "FR", lat: 49.0, lng: 2.5 },
  { code: "AMS", name: "阿姆斯特丹史基浦機場", city: "阿姆斯特丹", country: "NL", lat: 52.3, lng: 4.8 },
  { code: "FRA", name: "法蘭克福機場", city: "法蘭克福", country: "DE", lat: 50.0, lng: 8.6 },
  { code: "MUC", name: "慕尼黑機場", city: "慕尼黑", country: "DE", lat: 48.4, lng: 11.8 },
  { code: "ZRH", name: "蘇黎世機場", city: "蘇黎世", country: "CH", lat: 47.5, lng: 8.6 },
  { code: "VIE", name: "維也納機場", city: "維也納", country: "AT", lat: 48.1, lng: 16.6 },
  { code: "FCO", name: "羅馬菲烏米奇諾機場", city: "羅馬", country: "IT", lat: 41.8, lng: 12.2 },
  { code: "MXP", name: "米蘭馬爾彭薩機場", city: "米蘭", country: "IT", lat: 45.6, lng: 8.7 },
  { code: "MAD", name: "馬德里機場", city: "馬德里", country: "ES", lat: 40.5, lng: -3.6 },
  { code: "BCN", name: "巴塞隆納機場", city: "巴塞隆納", country: "ES", lat: 41.3, lng: 2.1 },
  { code: "LIS", name: "里斯本機場", city: "里斯本", country: "PT", lat: 38.8, lng: -9.1 },
  { code: "ATH", name: "雅典國際機場", city: "雅典", country: "GR", lat: 37.9, lng: 23.9 },
  { code: "PRG", name: "布拉格機場", city: "布拉格", country: "CZ", lat: 50.1, lng: 14.3 },
  { code: "CPH", name: "哥本哈根機場", city: "哥本哈根", country: "DK", lat: 55.6, lng: 12.6 },
  { code: "HEL", name: "赫爾辛基機場", city: "赫爾辛基", country: "FI", lat: 60.3, lng: 25.0 },
  { code: "JFK", name: "紐約甘迺迪機場", city: "紐約", country: "US", lat: 40.6, lng: -73.8 },
  { code: "LAX", name: "洛杉磯國際機場", city: "洛杉磯", country: "US", lat: 33.9, lng: -118.4 },
  { code: "SFO", name: "舊金山國際機場", city: "舊金山", country: "US", lat: 37.6, lng: -122.4 },
  { code: "SEA", name: "西雅圖機場", city: "西雅圖", country: "US", lat: 47.4, lng: -122.3 },
  { code: "ORD", name: "芝加哥歐海爾機場", city: "芝加哥", country: "US", lat: 42.0, lng: -87.9 },
  { code: "YVR", name: "溫哥華國際機場", city: "溫哥華", country: "CA", lat: 49.2, lng: -123.2 },
  { code: "YYZ", name: "多倫多皮爾森機場", city: "多倫多", country: "CA", lat: 43.7, lng: -79.6 },
];

export const DEFAULT_AIRPORT = "TPE";

export function airportOf(code: string | null | undefined) {
  return AIRPORTS.find((a) => a.code === code) ?? null;
}

export function airportLabel(code: string | null | undefined) {
  const airport = airportOf(code);
  return airport ? `${airport.city}（${airport.code}）` : code ?? "";
}

/** 依國家與座標找預設的出發地機場：台灣一律桃園；有座標時找最近的；否則桃園。 */
export function nearestAirport(input: { country?: string | null; lat?: number | null; lng?: number | null }) {
  if (input.country === "TW") return DEFAULT_AIRPORT;
  const { lat, lng } = input;
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return DEFAULT_AIRPORT;
  const rad = (d: number) => (d * Math.PI) / 180;
  const distance = (a: Airport) => {
    const dLat = rad(a.lat - lat);
    const dLng = rad(a.lng - lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(a.lat)) * Math.sin(dLng / 2) ** 2;
    return Math.asin(Math.sqrt(h));
  };
  return [...AIRPORTS].sort((a, b) => distance(a) - distance(b))[0].code;
}

/**
 * 從請求標頭推定預設機場。部署在 Vercel 時有連線位置的國家與座標標頭；
 * 其他環境沒有這些標頭，就用桃園。位置只在當下推定，不保存。
 */
export function airportFromHeaders(headers: Headers) {
  const number = (name: string) => {
    const value = headers.get(name);
    return value ? Number(value) : null;
  };
  return nearestAirport({
    country: headers.get("x-vercel-ip-country"),
    lat: number("x-vercel-ip-latitude"),
    lng: number("x-vercel-ip-longitude"),
  });
}
