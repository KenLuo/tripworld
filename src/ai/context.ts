import { eq, inArray } from "drizzle-orm";

import type { Db } from "@/db/client";
import type { ItemTime } from "@/db/json-types";
import { bookings, places } from "@/db/schema";
import { airportLabel } from "@/places/airports";
import { getTripView } from "@/trip/core";
import { tripTravelDates } from "@/trip/travel";
import { describeArrangement, sortArrangements } from "@/bookings/arrangement";
import { arrangementOf } from "@/bookings/bookings";

// 把整趟行程整理成給 AI 看的文字背景：城市與日期、每天已排的項目、航班與住宿、未排入。
// withIds 為真時附上識別碼，讓 AI 能在提案中指名要改哪一項（每日與單一項目的提案使用）。
// 不放訂位代號、座位、房號、費用等敏感欄位。

const SLOT: Record<string, string> = {
  morning: "上午", noon: "中午", afternoon: "下午", evening: "傍晚", night: "晚上", all_day: "全天",
  breakfast: "早餐", lunch: "午餐", dinner: "晚餐",
};

export function timeText(time: ItemTime | null | undefined) {
  if (!time) return "未定時段";
  return time.type === "clock" ? `${time.start}${time.end ? `–${time.end}` : ""}` : SLOT[time.slot] ?? time.slot;
}

const md = (date: string) => {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
};

export async function describeTripForAi(db: Db, tripId: string, options: { withIds?: boolean } = {}) {
  const view = await getTripView(db, tripId);
  const items = [
    ...view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items))),
    ...view.unscheduled,
  ];
  const placeIds = new Set<string>(view.segments.map((s) => s.cityPlaceId));
  for (const item of items) if (item.placeId) placeIds.add(item.placeId);
  const placeRows = placeIds.size
    ? await db
        .select({ id: places.id, name: places.name, lat: places.geoLat, lng: places.geoLng })
        .from(places)
        .where(inArray(places.id, [...placeIds]))
    : [];
  const name = (id: string | null) => (id ? placeRows.find((p) => p.id === id)?.name : undefined);
  const cityIds = new Set(view.segments.map((s) => s.cityPlaceId));
  // 使用者指定的地點（多半來自貼上的地圖連結）附上座標，AI 判斷區域與順路時以此為準。
  const position = (id: string | null) => {
    const row = id && !cityIds.has(id) ? placeRows.find((p) => p.id === id) : undefined;
    return row?.lat != null && row.lng != null ? `｛位置 ${row.lat.toFixed(4)},${row.lng.toFixed(4)}｝` : "";
  };
  const where = (item: { title: string; placeId: string | null }) => {
    const place = name(item.placeId);
    return `${place && place !== item.title ? `（${place}）` : ""}${position(item.placeId)}`;
  };
  const tripBookings = await db.select().from(bookings).where(eq(bookings.tripId, tripId));
  const id = (value: string) => (options.withIds ? ` [${value}]` : "");

  const lines: string[] = [];
  lines.push(`行程「${view.trip.title}」，${md(view.trip.startDate)} 抵達第一個城市，在目的地共 ${view.trip.totalNights} 晚，時區 ${view.trip.timezone}。`);
  const travel = tripTravelDates(view.trip);
  lines.push(
    `往返：${view.trip.originAirport ? `從 ${airportLabel(view.trip.originAirport)} ` : ""}${md(travel.departDate)} 出發、${md(travel.arriveDate)} 抵達` +
      `${view.trip.outboundNote ? `（${view.trip.outboundNote}）` : ""}；${md(travel.returnDate)} 搭回程、${md(travel.homeDate)} 回到出發地` +
      `${view.trip.returnNote ? `（${view.trip.returnNote}）` : ""}。改變總晚數時，回到家的日期會跟著移動。`,
  );

  // 已確定的安排（使用者核對過的訂位）：日期與時刻是真的，可以用來排銜接的交通。
  const fixed = sortArrangements(tripBookings.filter((b) => b.reviewed).flatMap((b) => arrangementOf(b) ?? []));
  if (fixed.length) {
    lines.push("已確定的安排（使用者已訂好，不可更動；時刻是當地時間）：");
    for (const a of fixed) lines.push(`- ${describeArrangement(a)}${a.note ? `（備註：${a.note}）` : ""}`);
  }

  for (const [index, segment] of view.segments.entries()) {
    const first = segment.days[0]?.date;
    const lodging = tripBookings.filter((b) => b.kind === "lodging" && b.reviewed && b.segmentId === segment.id);
    lines.push("");
    lines.push(
      `第 ${index + 1} 站：${name(segment.cityPlaceId) ?? "城市"}${id(segment.id)}，${segment.nights} 晚（${first ? md(first) : "?"} 起）` +
        (lodging.length ? `，已訂住宿 ${lodging.length} 筆` : ""),
    );
    for (const day of segment.days) {
      for (const variant of day.variants) {
        const label = variant.isPrimary ? "" : `（備案「${variant.label}」）`;
        const head = `  ${md(day.date)}${label}${id(variant.id)}${variant.title ? ` ${variant.title}` : ""}`;
        if (variant.items.length === 0) {
          if (variant.isPrimary) lines.push(`${head}：尚未安排`);
          continue;
        }
        lines.push(`${head}：`);
        for (const item of variant.items) {
          lines.push(`    - ${timeText(item.time)} ${item.title}${where(item)}${item.isKey ? "【重點】" : ""}${id(item.id)}`);
        }
      }
    }
  }
  if (view.unscheduled.length) {
    lines.push("");
    lines.push("未排入（還沒決定哪天）：");
    for (const item of view.unscheduled) {
      const note = item.description?.trim().replace(/\s+/g, " ");
      lines.push(`- ${item.title}${where(item)}${id(item.id)}${note ? `：${note.length > 160 ? `${note.slice(0, 160)}…` : note}` : ""}`);
    }
  }
  if (lines.some((line) => line.includes("｛位置"))) {
    lines.push("");
    lines.push(
      "｛位置 緯度,經度｝是使用者在地圖上指定的那個地點（例如連鎖店的某一家分店）。判斷它在哪一區、和哪些地方順路時一律以這個座標為準，" +
        "不要改用同名的其他分店；說明裡也不要寫出座標數字。",
    );
  }
  return { text: lines.join("\n"), view };
}
