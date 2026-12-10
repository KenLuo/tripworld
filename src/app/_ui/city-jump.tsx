"use client";

// 長行程的城市快捷列（T22）：日期列一長（驗收旅行 26 天），後段的日子要橫滑很久。
// 城市全部顯示（換行，不需捲動）；點城市就跳到那個城市段的第一天，日期列只列這個城市的日子，
// 再點一次日期即可到達任一天（每日畫面的日期列不換行、左右滑動；閱覽頁的日期列換行）。

export type CityStop = { key: string; label: string; /** 跳過去要選的日子（日期或識別碼） */ target: string; days: number };

/** 依日子順序，把連續同一城市的日子合成一站。 */
export function cityStops<T>(days: readonly T[], cityOf: (day: T) => string, targetOf: (day: T) => string): CityStop[] {
  const stops: CityStop[] = [];
  days.forEach((day, index) => {
    const label = cityOf(day);
    const last = stops[stops.length - 1];
    if (last && last.label === label) last.days += 1;
    else stops.push({ key: `${index}-${label}`, label, target: targetOf(day), days: 1 });
  });
  return stops;
}

/** 日子不多時不顯示。 */
export const CITY_JUMP_MIN_DAYS = 8;

export function CityJump({
  stops,
  currentKey,
  onJump,
  className = "",
}: {
  stops: CityStop[];
  currentKey: string | null;
  onJump: (target: string) => void;
  className?: string;
}) {
  if (stops.length < 2) return null;
  return (
    <nav aria-label="依城市跳到" className={className}>
      <ul className="flex flex-wrap gap-1.5">
        {stops.map((stop) => {
          const current = stop.key === currentKey;
          return (
            <li key={stop.key}>
              <button
                type="button"
                onClick={() => onJump(stop.target)}
                aria-current={current ? "true" : undefined}
                aria-label={`${stop.label}（${stop.days} 天）`}
                data-testid="city-jump"
                className={`rounded-full px-2.5 py-1 text-xs whitespace-nowrap ${current ? "bg-ink text-paper" : "border border-line bg-card text-muted"}`}
              >
                {stop.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** 某一天屬於哪一站（以日子在列表中的位置判斷）。 */
export function stopKeyAt(stops: readonly CityStop[], dayIndex: number) {
  let start = 0;
  for (const stop of stops) {
    if (dayIndex < start + stop.days) return stop.key;
    start += stop.days;
  }
  return null;
}
