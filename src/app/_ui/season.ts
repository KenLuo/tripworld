// 依日期決定季節配色。北半球 3–5 月春、6–8 月夏、9–11 月秋、12–2 月冬；
// 目的地在南半球時（依時區判斷）季節相反。熱帶地區暫不區分，仍依月份。

export type Season = "spring" | "summer" | "autumn" | "winter";

const NAMES: Record<Season, string> = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };
const ORDER: Season[] = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];
const FLIP: Record<Season, Season> = { spring: "autumn", summer: "winter", autumn: "spring", winter: "summer" };

const SOUTHERN = [
  /^Australia\//,
  /^Pacific\/(Auckland|Chatham|Fiji)$/,
  /^America\/(Argentina\/|Santiago|Sao_Paulo|Montevideo|Asuncion|Lima|La_Paz)/,
  /^Africa\/(Johannesburg|Maputo|Windhoek|Harare|Lusaka)$/,
  /^Indian\/(Mauritius|Reunion)$/,
];

export function isSouthern(timezone: string | null | undefined) {
  return !!timezone && SOUTHERN.some((pattern) => pattern.test(timezone));
}

export function seasonOf(isoDate: string, timezone?: string | null): Season {
  const month = Number(isoDate.slice(5, 7));
  const season = ORDER[month - 1];
  return isSouthern(timezone) ? FLIP[season] : season;
}

export function seasonName(season: Season) {
  return NAMES[season];
}

/** 套用季節配色的 class（定義在 globals.css）。 */
export function seasonClass(season: Season) {
  return `season-${season}`;
}
