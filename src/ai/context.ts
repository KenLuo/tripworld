import { eq, inArray } from "drizzle-orm";

import type { Db } from "@/db/client";
import type { ItemTime } from "@/db/json-types";
import { bookings, places } from "@/db/schema";
import { airportLabel } from "@/places/airports";
import { getTripView } from "@/trip/core";
import { tripTravelDates } from "@/trip/travel";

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
    ? await db.select({ id: places.id, name: places.name }).from(places).where(inArray(places.id, [...placeIds]))
    : [];
  const name = (id: string | null) => (id ? placeRows.find((p) => p.id === id)?.name : undefined);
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

  const flights = tripBookings.filter((b) => b.kind === "flight");
  if (flights.length) {
    lines.push("航班（日期已定）：");
    for (const f of flights) {
      const when = [f.departAt && `${f.departAt.toISOString().slice(0, 10)} 起飛`, f.arriveAt && `${f.arriveAt.toISOString().slice(0, 10)} 抵達`]
        .filter(Boolean)
        .join("、");
      lines.push(`- ${[f.airline, f.flightNumber].filter(Boolean).join(" ") || "航班"}${when ? `：${when}` : ""}`);
    }
  }

  for (const [index, segment] of view.segments.entries()) {
    const first = segment.days[0]?.date;
    const lodging = tripBookings.filter((b) => b.kind === "lodging" && b.segmentId === segment.id);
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
          const where = name(item.placeId);
          lines.push(
            `    - ${timeText(item.time)} ${item.title}${where && where !== item.title ? `（${where}）` : ""}${item.isKey ? "【重點】" : ""}${id(item.id)}`,
          );
        }
      }
    }
  }
  if (view.unscheduled.length) {
    lines.push("");
    lines.push("未排入（還沒決定哪天）：");
    for (const item of view.unscheduled) lines.push(`- ${item.title}${id(item.id)}`);
  }
  return { text: lines.join("\n"), view };
}
