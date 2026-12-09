// 天氣服務的呼叫（T20）。目前用 Open-Meteo：免費層不需金鑰、限非商業用途、須標示來源。
//
// 位置不用 Google Places 的座標（那是地圖服務的快取，條款限制用途），改由 Open-Meteo 自己的地名查詢取得。
// 測試以替身代替這個介面，不連外。

export type DailyForecast = { date: string; highC: number; lowC: number; rainProbability: number };

export type WeatherProvider = {
  /** 顯示在畫面上的資料來源名稱。 */
  name: string;
  /** 以城市名稱（英文較準）找位置；找不到回傳 null。 */
  locate(cityName: string): Promise<{ latitude: number; longitude: number } | null>;
  /** 取得某段日期（含頭尾，當地日期）的每日預報；沒有資料的日子不回傳。 */
  forecast(location: { latitude: number; longitude: number }, from: string, to: string): Promise<DailyForecast[]>;
};

const TIMEOUT_MS = 10_000;

async function getJson(url: URL) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`天氣服務回應 ${response.status}`);
  return (await response.json()) as unknown;
}

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

export const openMeteo: WeatherProvider = {
  name: "Open-Meteo.com",
  async locate(cityName) {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.searchParams.set("name", cityName);
    url.searchParams.set("count", "1");
    url.searchParams.set("language", "en");
    url.searchParams.set("format", "json");
    const data = (await getJson(url)) as { results?: { latitude?: unknown; longitude?: unknown }[] };
    const first = data.results?.[0];
    const latitude = num(first?.latitude);
    const longitude = num(first?.longitude);
    return latitude === null || longitude === null ? null : { latitude, longitude };
  },
  async forecast(location, from, to) {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(location.latitude));
    url.searchParams.set("longitude", String(location.longitude));
    url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_probability_max");
    url.searchParams.set("timezone", "auto");
    url.searchParams.set("start_date", from);
    url.searchParams.set("end_date", to);
    const data = (await getJson(url)) as {
      daily?: { time?: unknown[]; temperature_2m_max?: unknown[]; temperature_2m_min?: unknown[]; precipitation_probability_max?: unknown[] };
    };
    const daily = data.daily;
    if (!daily || !Array.isArray(daily.time)) return [];
    return daily.time.flatMap((date, i) => {
      const highC = num(daily.temperature_2m_max?.[i]);
      const lowC = num(daily.temperature_2m_min?.[i]);
      const rain = num(daily.precipitation_probability_max?.[i]);
      if (typeof date !== "string" || highC === null || lowC === null) return [];
      return [{ date, highC, lowC, rainProbability: Math.min(100, Math.max(0, Math.round(rain ?? 0))) }];
    });
  },
};
