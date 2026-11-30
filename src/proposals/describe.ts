import type { Operation } from "./operations";

// 把提案的每一項操作寫成看得懂的差異說明，顯示在採用前。純函式，伺服器與畫面共用。

export type DescribeContext = {
  segments: Record<string, { city: string; nights: number }>;
  days: Record<string, { label: string }>;
  variants: Record<string, { label: string; dayLabel: string }>;
  items: Record<string, { title: string; where: string }>;
  places: Record<string, { name: string }>;
};

export type Change = {
  action: "add" | "change" | "remove" | "move";
  text: string;
  before?: string;
  after?: string;
};

const SLOT_LABELS: Record<string, string> = {
  morning: "上午", noon: "中午", afternoon: "下午", evening: "傍晚", night: "晚上", all_day: "全天",
  breakfast: "早餐", lunch: "午餐", dinner: "晚餐",
};

function timeText(time: { type: "clock"; start: string; end?: string } | { type: "slot"; slot: string } | undefined) {
  if (!time) return "";
  return time.type === "clock" ? `${time.start}${time.end ? `–${time.end}` : ""} ` : `${SLOT_LABELS[time.slot] ?? time.slot} `;
}

export function describeOperation(op: Operation, ctx: DescribeContext): Change {
  const place = (id: string) => ctx.places[id]?.name ?? "（地點）";
  const segment = (id: string) => ctx.segments[id];
  const variantWhere = (id: string | null) =>
    id ? `${ctx.variants[id]?.dayLabel ?? "某一天"}${ctx.variants[id]?.label && ctx.variants[id].label !== "主行程" ? `（${ctx.variants[id].label}）` : ""}` : "未排入";

  switch (op.op) {
    case "add_segment":
      return {
        action: "add",
        text: `新增城市「${place(op.cityPlaceId)}」${op.nights} 晚${op.atOrder !== undefined ? `，排在第 ${op.atOrder + 1} 站` : ""}`,
        after: op.suggestionReason,
      };
    case "update_segment": {
      const s = segment(op.segmentId);
      const parts: string[] = [];
      if (op.changes.nights !== undefined) parts.push("晚數");
      if (op.changes.arrival !== undefined) parts.push("交通");
      if (op.changes.suggestionReason !== undefined || op.changes.suggestedNightsMin !== undefined) parts.push("建議天數");
      if (op.changes.note !== undefined) parts.push("備註");
      return {
        action: "change",
        text: `調整「${s?.city ?? "城市段"}」的${parts.join("、")}`,
        before: op.changes.nights !== undefined && s ? `${s.nights} 晚` : undefined,
        after: op.changes.nights !== undefined ? `${op.changes.nights} 晚` : op.changes.suggestionReason ?? undefined,
      };
    }
    case "remove_segment":
      return { action: "remove", text: `移除城市「${segment(op.segmentId)?.city ?? "城市段"}」（每日項目回到未排入）` };
    case "move_segment":
      return { action: "move", text: `把「${segment(op.segmentId)?.city ?? "城市段"}」移到第 ${op.toOrder + 1} 站` };
    case "add_item":
      return {
        action: "add",
        text: `在 ${variantWhere(op.variantId)} 新增 ${timeText(op.item.time)}「${op.item.title}」`,
        after: [op.item.placeId ? `地點：${place(op.item.placeId)}` : "", op.item.description ?? ""].filter(Boolean).join("；") || undefined,
      };
    case "update_item": {
      const item = ctx.items[op.itemId];
      const changed = Object.keys(op.changes);
      return {
        action: "change",
        text: `修改「${item?.title ?? "項目"}」（${item?.where ?? ""}）`,
        before: changed.includes("title") ? item?.title : undefined,
        after:
          [
            op.changes.title ? `名稱：${op.changes.title}` : "",
            op.changes.time ? `時間：${timeText(op.changes.time).trim()}` : "",
            op.changes.description ? `說明：${op.changes.description}` : "",
            op.changes.placeId ? `地點：${place(op.changes.placeId)}` : "",
          ]
            .filter(Boolean)
            .join("；") || changed.join("、"),
      };
    }
    case "remove_item": {
      const item = ctx.items[op.itemId];
      return { action: "remove", text: `刪除「${item?.title ?? "項目"}」（${item?.where ?? ""}）` };
    }
    case "move_item": {
      const item = ctx.items[op.itemId];
      return {
        action: "move",
        text: `把「${item?.title ?? "項目"}」移到 ${variantWhere(op.toVariantId)}`,
        before: item?.where,
      };
    }
    case "add_variant":
      return {
        action: "add",
        text: `在 ${ctx.days[op.dayId]?.label ?? "某一天"} 新增備案「${op.variant.label}」`,
        after: [op.variant.condition ? `適用：${op.variant.condition}` : "", op.variant.summary ?? ""].filter(Boolean).join("；") || undefined,
      };
    case "update_variant":
      return {
        action: "change",
        text: `修改 ${ctx.variants[op.variantId]?.dayLabel ?? "某一天"} 的標題或說明`,
        after: [op.changes.title, op.changes.summary].filter(Boolean).join("；") || undefined,
      };
    case "upsert_trip_place":
      return { action: "change", text: `更新「${place(op.placeId)}」的景點卡（不在還原範圍內）`, after: op.card.blurb };
    case "upsert_tip_section":
      return { action: "add", text: `新增行程資訊「${op.section.title}」（不在還原範圍內）` };
    case "update_trip":
      return { action: "change", text: "修改行程名稱或主題", after: [op.changes.title, op.changes.theme].filter(Boolean).join("；") };
  }
}
