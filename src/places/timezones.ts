import { CITY_TIMEZONES } from "./timezone-data";

// 由城市名稱判斷時區。地點服務（T7）完成前的做法：常見旅遊城市的對照表。
// 判斷不出來時回傳 null，畫面才請使用者補選。

const normalize = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

type Entry = { alias: string; timezone: string };

const ENTRIES: Entry[] = CITY_TIMEZONES.flatMap(([timezone, cities]) =>
  cities.split("|").flatMap((city) => city.split("/").map((alias) => ({ alias: normalize(alias), timezone }))),
);
// 長的別名優先，避免「台中」被較短的別名搶先比對。
ENTRIES.sort((a, b) => b.alias.length - a.alias.length);

export function guessTimezone(cityName: string): string | null {
  const name = normalize(cityName);
  if (!name) return null;
  const exact = ENTRIES.find((e) => e.alias === name);
  if (exact) return exact.timezone;
  // 「里斯本市區」「Porto, Portugal」之類，名稱裡包含已知城市。
  const partial = ENTRIES.find((e) => e.alias.length >= 2 && name.includes(e.alias));
  return partial?.timezone ?? null;
}

/** 是否為執行環境認得的時區（含別名，例如 Asia/Ho_Chi_Minh 與 Asia/Saigon）。 */
export function isValidTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/** 依城市順序判斷行程時區：以第一個判斷得出的城市為準。 */
export function guessTripTimezone(cityNames: readonly string[]) {
  for (const city of cityNames) {
    const timezone = guessTimezone(city);
    if (timezone) return { timezone, fromCity: city };
  }
  return null;
}

/** 建議城市名稱（建立行程時的輸入提示）：每個時區列的中文名稱。 */
export const CITY_SUGGESTIONS: readonly string[] = CITY_TIMEZONES.flatMap(([, cities]) =>
  cities.split("|").map((city) => city.split("/")[0]),
);

/** 依對照表找城市的英文名稱（同一城市第一個拉丁字母的別名）；查不到回傳 null。 */
export function englishCityName(cityName: string): string | null {
  const name = normalize(cityName);
  if (!name) return null;
  for (const [, cities] of CITY_TIMEZONES) {
    for (const city of cities.split("|")) {
      const aliases = city.split("/");
      if (aliases.some((alias) => normalize(alias) === name)) return aliases.find((alias) => /^[A-Za-z]/.test(alias)) ?? null;
    }
  }
  return null;
}
