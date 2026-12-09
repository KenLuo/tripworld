import { and, asc, eq, inArray } from "drizzle-orm";

import { type Actor, assertCanOnTrip, getTripAccess } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { bookings, items, places } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { addBooking, addItem, getTripView, type NewItem, removeBooking, removeItem, TripRuleError, type TripView, updateBooking } from "@/trip/core";
import { tripTravelDates } from "@/trip/travel";

import {
  type Arrangement,
  arrangementConflicts,
  arrangementSchema,
  cleanArrangement,
  sortArrangements,
  staysOf,
} from "./arrangement";

// 行程的已確定安排（訂位）：新增、修改、核對、刪除，以及對應的行程項目。
// 已核對的安排會在對應的日子產生項目（航班、入住與退房、門票、交通），時間用確定的鐘點；
// 這是使用者的資料，不是 AI 的提案，所以直接經核心邏輯寫入。
// 權限一律經權限模組：修改要 trip.edit，看訂位代號與費用要 trip.viewSensitive。

export type ArrangementDeps = { places: PlacesProvider | null };

type BookingRow = typeof bookings.$inferSelect;

export type TripArrangement = Arrangement & {
  id: string;
  source: "user" | "ai" | "parsed";
  reviewed: boolean;
  segmentId: string | null;
};

/** 訂位資料列轉成安排。早期只有航班欄位的訂位（例如種子資料）以起飛時刻補上日期。 */
export function arrangementOf(row: BookingRow, cityName?: string): TripArrangement | null {
  const startDate = row.startDate ?? row.departAt?.toISOString().slice(0, 10);
  if (!startDate) return null;
  const parsed = arrangementSchema.safeParse(
    cleanArrangement({
      kind: row.kind,
      title: row.title ?? ([row.airline, row.flightNumber].filter(Boolean).join(" ") || (row.kind === "lodging" ? "住宿" : "訂位")),
      startDate,
      startTime: row.startTime,
      endDate: row.endDate ?? row.arriveAt?.toISOString().slice(0, 10),
      endTime: row.endTime,
      from: row.fromName,
      to: row.toName,
      city: cityName,
      carrier: row.airline,
      number: row.flightNumber,
      confirmationCode: row.confirmationCode,
      costAmount: row.costAmount,
      costCurrency: row.costCurrency,
      note: row.note,
    }),
  );
  if (!parsed.success) return null;
  return { ...parsed.data, id: row.id, source: row.source, reviewed: row.reviewed, segmentId: row.segmentId };
}

/** 把行程的城市段換成日期範圍（第一晚到離開那天）。 */
export async function tripStays(db: Db, view: TripView) {
  const ids = view.segments.map((s) => s.cityPlaceId);
  const names = ids.length ? await db.select({ id: places.id, name: places.name }).from(places).where(inArray(places.id, ids)) : [];
  const nameOf = (id: string) => names.find((p) => p.id === id)?.name ?? "城市";
  return staysOf(
    view.trip.startDate,
    view.segments.map((s) => ({ name: nameOf(s.cityPlaceId), nights: s.nights })),
  ).map((stay, index) => ({ ...stay, segmentId: view.segments[index].id }));
}

/** 行程的已確定安排（依日期排序）與日期衝突。看不到敏感欄位的人拿不到訂位代號與費用；訪客拿不到備註。 */
export async function listTripArrangements(db: Db, actor: Actor, tripId: string) {
  await assertCanOnTrip(db, actor, tripId, "trip.view");
  const access = await getTripAccess(db, actor, tripId);
  const view = await getTripView(db, tripId);
  const stays = await tripStays(db, view);
  const rows = await db.select().from(bookings).where(eq(bookings.tripId, tripId)).orderBy(asc(bookings.createdAt));
  const list = sortArrangements(
    rows.flatMap((row) => {
      const a = arrangementOf(row);
      if (!a) return [];
      return [
        {
          ...a,
          confirmationCode: access.canSee("confirmationCode") ? a.confirmationCode : undefined,
          costAmount: access.canSee("cost") ? a.costAmount : undefined,
          costCurrency: access.canSee("cost") ? a.costCurrency : undefined,
          // 備註是自由文字（確認信解析時可能含代號、座位、房號），訪客一律看不到。
          note: access.can("trip.viewSensitive") ? a.note : undefined,
        },
      ];
    }),
  );
  const travel = tripTravelDates(view.trip);
  const conflicts = arrangementConflicts(
    list.filter((a) => a.reviewed),
    { departDate: travel.departDate, homeDate: travel.homeDate, stays },
  );
  return { list, conflicts, pending: list.filter((a) => !a.reviewed).length, canEdit: access.can("trip.edit") };
}

function parseArrangement(input: unknown): Arrangement {
  const parsed = arrangementSchema.safeParse(cleanArrangement((input ?? {}) as Record<string, unknown>));
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "安排的格式不正確");
  return parsed.data;
}

/** 安排對應到訂位欄位。 */
function bookingFields(a: Arrangement) {
  return {
    kind: a.kind,
    title: a.title,
    startDate: a.startDate,
    startTime: a.startTime ?? null,
    endDate: a.endDate ?? null,
    endTime: a.endTime ?? null,
    fromName: a.from ?? null,
    toName: a.to ?? null,
    airline: a.carrier ?? null,
    flightNumber: a.number ?? null,
    confirmationCode: a.confirmationCode ?? null,
    costAmount: a.costAmount ?? null,
    costCurrency: a.costCurrency ?? null,
    note: a.note ?? null,
  };
}

/** 住宿與門票的地點經地點服務對應（只存識別碼）；住宿必須有地點。 */
async function placeFor(db: Db, deps: ArrangementDeps, a: Arrangement, tripId: string, userId: string) {
  if (a.kind !== "lodging" && a.kind !== "ticket") return null;
  const query = [a.title, a.address ?? a.city].filter(Boolean).join(" ");
  const result = await resolvePlace(
    db,
    { provider: deps.places },
    { input: query, name: a.title, kind: a.kind === "lodging" ? "hotel" : "sight", tripId, userId },
  );
  return result.placeId;
}

/** 已核對的安排在行程裡對應的項目：放在對應日期的主版本，日期不在行程內的不產生。 */
export function itemsForArrangement(
  a: Arrangement,
  days: { date: string; variantId: string }[],
  options: { bookingId: string; placeId: string | null; plan?: string; source: "user" | "parsed" },
): NewItem[] {
  const dayOf = (date: string | undefined) => (date ? days.find((d) => d.date === date)?.variantId : undefined);
  const clock = (time: string | undefined) => (time ? { type: "clock" as const, start: time } : undefined);
  const route = a.from || a.to ? `${a.from ?? "?"} → ${a.to ?? "?"}` : "";
  const describe = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("\n") || undefined;
  const base = { bookingId: options.bookingId, source: options.source, isKey: true };
  switch (a.kind) {
    case "flight":
    case "transport": {
      const kind = a.kind === "flight" ? "flight" : "transit";
      const departDay = dayOf(a.startDate);
      const arrive = a.endTime ? `${a.endTime} 抵達` : "";
      if (departDay) {
        return [{ ...base, kind, variantId: departDay, title: a.title, time: clock(a.startTime), description: describe(route, arrive, options.plan) }];
      }
      const arriveDay = dayOf(a.endDate ?? a.startDate);
      if (arriveDay) {
        return [{ ...base, kind, variantId: arriveDay, title: `${a.title}（抵達）`, time: clock(a.endTime), description: describe(route, options.plan) }];
      }
      return [];
    }
    case "lodging": {
      const result: NewItem[] = [];
      const inDay = dayOf(a.startDate);
      const outDay = dayOf(a.endDate);
      const placeId = options.placeId ?? undefined;
      if (inDay) {
        result.push({ ...base, isKey: false, kind: "lodging", lodgingAction: "check_in", variantId: inDay, title: `入住 ${a.title}`, time: clock(a.startTime), placeId, description: describe(a.address, options.plan) });
      }
      if (outDay) {
        result.push({ ...base, isKey: false, kind: "lodging", lodgingAction: "check_out", variantId: outDay, title: `退房 ${a.title}`, time: clock(a.endTime), placeId });
      }
      return result;
    }
    case "ticket": {
      const day = dayOf(a.startDate);
      if (!day) return [];
      return [{ ...base, kind: "activity", variantId: day, title: a.title, time: clock(a.startTime), placeId: options.placeId ?? undefined, description: describe(a.note, options.plan) }];
    }
  }
}

function primaryDays(view: TripView) {
  return view.segments.flatMap((s) =>
    s.days.flatMap((d) => {
      const primary = d.variants.find((v) => v.isPrimary);
      return primary ? [{ date: d.date, variantId: primary.id }] : [];
    }),
  );
}

async function createItems(db: Db, tripId: string, userId: string, bookingId: string, a: Arrangement, placeId: string | null, source: "user" | "parsed", plan?: string) {
  const view = await getTripView(db, tripId);
  for (const item of itemsForArrangement(a, primaryDays(view), { bookingId, placeId, plan, source })) {
    await addItem(db, tripId, userId, item);
  }
}

async function removeItemsOf(db: Db, tripId: string, userId: string, bookingId: string) {
  const linked = await db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.tripId, tripId), eq(items.bookingId, bookingId)));
  for (const item of linked) await removeItem(db, tripId, userId, item.id);
}

/**
 * 寫入一筆安排（不檢查權限，由呼叫端負責）：住宿對應城市段，已核對的同時產生行程項目。
 * 建立行程時由草案帶入，以及以下有權限檢查的入口共用。
 */
export async function recordArrangement(
  db: Db,
  deps: ArrangementDeps,
  tripId: string,
  userId: string,
  input: unknown,
  options: { source: "user" | "parsed"; reviewed: boolean; plan?: string },
) {
  const a = parseArrangement(input);
  const placeId = await placeFor(db, deps, a, tripId, userId);
  const view = await getTripView(db, tripId);
  const stays = await tripStays(db, view);
  const stay = a.kind === "lodging" ? stays.find((s) => a.startDate >= s.start && (a.endDate ?? a.startDate) <= s.end) : undefined;
  const bookingId = await addBooking(db, tripId, {
    ...bookingFields(a),
    status: "booked",
    source: options.source,
    reviewed: options.reviewed,
    placeId,
    segmentId: stay?.segmentId ?? null,
  });
  if (options.reviewed) await createItems(db, tripId, userId, bookingId, a, placeId, options.source, options.plan);
  return bookingId;
}

/** 使用者自己新增一筆安排（視為已核對）。 */
export async function addTripArrangement(db: Db, deps: ArrangementDeps, actor: Actor, tripId: string, input: unknown) {
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  if (actor.kind !== "user") throw new TripRuleError("請先登入");
  return recordArrangement(db, deps, tripId, actor.userId, input, { source: "user", reviewed: true });
}

async function bookingOf(db: Db, tripId: string, bookingId: string) {
  const [row] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.tripId, tripId)));
  if (!row) throw new TripRuleError("找不到這筆安排");
  return row;
}

/**
 * 修改一筆安排；修改即代表使用者核對過。對應的項目依新的內容重建
 * （先移除舊的、再依新的日期與時間產生）。
 */
export async function updateTripArrangement(db: Db, deps: ArrangementDeps, actor: Actor, tripId: string, bookingId: string, input: unknown) {
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  await assertCanOnTrip(db, actor, tripId, "trip.viewSensitive");
  if (actor.kind !== "user") throw new TripRuleError("請先登入");
  const row = await bookingOf(db, tripId, bookingId);
  const a = parseArrangement(input);
  if (a.kind !== row.kind) throw new TripRuleError("不能改變安排的種類，請刪除後重新新增");
  const placeId = row.title === a.title && row.placeId ? row.placeId : await placeFor(db, deps, a, tripId, actor.userId);
  const view = await getTripView(db, tripId);
  const stays = await tripStays(db, view);
  const stay = a.kind === "lodging" ? stays.find((s) => a.startDate >= s.start && (a.endDate ?? a.startDate) <= s.end) : undefined;
  await updateBooking(db, tripId, bookingId, { ...bookingFields(a), reviewed: true, placeId, segmentId: stay?.segmentId ?? null });
  await removeItemsOf(db, tripId, actor.userId, bookingId);
  await createItems(db, tripId, actor.userId, bookingId, a, placeId, row.source === "parsed" ? "parsed" : "user");
}

/** 核對無誤：標為已核對並產生行程項目。 */
export async function confirmTripArrangement(db: Db, actor: Actor, tripId: string, bookingId: string) {
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  if (actor.kind !== "user") throw new TripRuleError("請先登入");
  const row = await bookingOf(db, tripId, bookingId);
  if (row.reviewed) return;
  const a = arrangementOf(row);
  if (!a) throw new TripRuleError("這筆安排缺少日期，請先編輯");
  await updateBooking(db, tripId, bookingId, { reviewed: true });
  await createItems(db, tripId, actor.userId, bookingId, a, row.placeId, row.source === "parsed" ? "parsed" : "user");
}

/** 刪除一筆安排與它產生的行程項目。 */
export async function removeTripArrangement(db: Db, actor: Actor, tripId: string, bookingId: string) {
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  if (actor.kind !== "user") throw new TripRuleError("請先登入");
  await bookingOf(db, tripId, bookingId);
  await removeItemsOf(db, tripId, actor.userId, bookingId);
  await removeBooking(db, tripId, bookingId);
}
