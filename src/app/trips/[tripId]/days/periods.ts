import type { ItemTime } from "@/db/json-types";

// 每日畫面依時段分組。有鐘點的項目依鐘點歸入時段；沒有時間的項目放在「未定時段」。

export const periods = ["all_day", "morning", "noon", "afternoon", "evening", "night", "anytime"] as const;
export type Period = (typeof periods)[number];

export const PERIOD_LABELS: Record<Period, string> = {
  all_day: "全天",
  morning: "上午",
  noon: "中午",
  afternoon: "下午",
  evening: "傍晚",
  night: "晚上",
  anytime: "未定時段",
};

/** 新增項目時，各時段預設使用的時段值。 */
export const PERIOD_SLOT: Record<Exclude<Period, "anytime">, Extract<ItemTime, { type: "slot" }>["slot"]> = {
  all_day: "all_day",
  morning: "morning",
  noon: "noon",
  afternoon: "afternoon",
  evening: "evening",
  night: "night",
};

export function periodOf(time: ItemTime | null | undefined): Period {
  if (!time) return "anytime";
  if (time.type === "slot") {
    switch (time.slot) {
      case "all_day":
        return "all_day";
      case "morning":
      case "breakfast":
        return "morning";
      case "noon":
      case "lunch":
        return "noon";
      case "afternoon":
        return "afternoon";
      case "evening":
      case "dinner":
        return "evening";
      case "night":
        return "night";
    }
  }
  const [hour, minute] = time.start.split(":").map(Number);
  const minutes = hour * 60 + minute;
  if (minutes < 11 * 60) return "morning";
  if (minutes < 14 * 60) return "noon";
  if (minutes < 17 * 60) return "afternoon";
  if (minutes < 19 * 60) return "evening";
  return "night";
}

const SLOT_LABELS: Record<string, string> = {
  morning: "上午",
  noon: "中午",
  afternoon: "下午",
  evening: "傍晚",
  night: "晚上",
  all_day: "全天",
  breakfast: "早餐",
  lunch: "午餐",
  dinner: "晚餐",
};

/**
 * 卡片上顯示的時間：鐘點照寫，時段顯示中文。
 * 在分組畫面裡（inGroup），時段與分組標題相同時不重複顯示；三餐仍顯示。
 */
export function timeLabel(time: ItemTime | null | undefined, inGroup = false) {
  if (!time) return null;
  if (inGroup && time.type === "slot" && !["breakfast", "lunch", "dinner"].includes(time.slot)) return null;
  if (time.type === "clock") return time.end ? `${time.start}–${time.end}` : time.start;
  return SLOT_LABELS[time.slot] ?? time.slot;
}

/** 閱覽頁補記計畫外項目時可選的時段（#124）：沒有項目也列出，旁邊放補記按鈕。 */
export const RECORD_PERIODS = ["morning", "noon", "afternoon", "evening", "night"] as const satisfies readonly Period[];

/** 依時段分組，組內維持原本的順序。只回傳有項目的時段，以及 `always` 指定要列出的時段。 */
export function groupByPeriod<T extends { time: ItemTime | null; order: number }>(items: readonly T[], always: readonly Period[] = []) {
  const sorted = [...items].sort((a, b) => a.order - b.order);
  return periods
    .map((period) => ({ period, items: sorted.filter((item) => periodOf(item.time) === period) }))
    .filter((group) => group.items.length > 0 || always.includes(group.period));
}
