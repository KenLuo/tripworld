import { AsyncLocalStorage } from "node:async_hooks";

import { and, asc, desc, eq, getTableColumns, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";

import type { Db } from "@/db/client";
import { checkSharePassword, hashSharePassword, newShareSlug } from "@/auth/share";
import {
  arrivalSchema,
  type Arrival,
  type ItemTime,
  itemTimeSchema,
  revealFieldsSchema,
  type SensitiveField,
  weatherSnapshotSchema,
} from "@/db/json-types";
import { dateOfDay, hasExactlyOnePrimary, nightsMatchTotal } from "@/db/rules";
import {
  bookings,
  changeLogs,
  dayVariants,
  itemRecords,
  items,
  photos,
  places,
  shareLinks,
  tipSections,
  transitLines,
  tripDays,
  tripMembers,
  tripPlaces,
  trips,
  tripSegments,
  users,
  wishItems,
} from "@/db/schema";
import {
  bookingInput,
  itemInput,
  recordInput,
  tipSectionInput,
  transitLineInput,
  tripInput,
  tripPlaceInput,
} from "@/db/validation";

// 行程核心邏輯：行程資料的一切修改都經由這裡。
//
// 不變條件（每次修改後都會檢查，不符就整筆交易取消）：
// 1. 各城市段晚數總和等於行程總晚數；總晚數由城市段推算，不單獨修改。
// 2. 城市段有 N 晚就有 N 天（段內序號 0 到 N-1）；最後一段多一天，是離開當天。
// 3. 每天恰有一個主版本。
//
// 權限不在這裡判斷：呼叫端必須先經權限模組確認操作者可以修改這趟行程。

export class TripRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TripRuleError";
  }
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const PRIMARY_LABEL = "主行程";
/** 每趟行程保留多少步可還原的修改。更早的紀錄仍在，但不能再還原。 */
export const UNDO_DEPTH = 50;

// ---------- 快照 ----------

type Snapshot = {
  trip: typeof trips.$inferSelect;
  segments: (typeof tripSegments.$inferSelect)[];
  days: (typeof tripDays.$inferSelect)[];
  variants: (typeof dayVariants.$inferSelect)[];
  items: (typeof items.$inferSelect)[];
};

async function loadSegments(tx: Tx, tripId: string) {
  return tx
    .select()
    .from(tripSegments)
    .where(eq(tripSegments.tripId, tripId))
    .orderBy(asc(tripSegments.order), asc(tripSegments.id));
}

async function takeSnapshot(tx: Tx, tripId: string): Promise<Snapshot> {
  const [trip] = await tx.select().from(trips).where(eq(trips.id, tripId));
  if (!trip) throw new TripRuleError("找不到這趟行程");
  const segments = await loadSegments(tx, tripId);
  const segmentIds = segments.map((s) => s.id);
  const days = segmentIds.length
    ? await tx.select().from(tripDays).where(inArray(tripDays.segmentId, segmentIds))
    : [];
  const dayIds = days.map((d) => d.id);
  const variants = dayIds.length
    ? await tx.select().from(dayVariants).where(inArray(dayVariants.dayId, dayIds))
    : [];
  const tripItems = await tx.select().from(items).where(eq(items.tripId, tripId));
  return { trip, segments, days, variants, items: tripItems };
}

// ---------- 結構同步與檢查 ----------

/**
 * 依城市段的順序與晚數，補齊或移除每日，並更新總晚數。
 * 被移除的那幾天，底下的項目不會消失，而是回到「未排入」。
 */
async function syncStructure(tx: Tx, tripId: string, previousLastSegmentId?: string) {
  const segments = await loadSegments(tx, tripId);
  if (segments.length === 0) throw new TripRuleError("行程至少要有一個城市段");

  // 順序重新編為連續的 0、1、2…
  for (const [index, segment] of segments.entries()) {
    if (segment.order !== index) {
      await tx.update(tripSegments).set({ order: index }).where(eq(tripSegments.id, segment.id));
    }
  }

  const totalNights = segments.reduce((sum, s) => sum + s.nights, 0);
  await tx
    .update(trips)
    .set({ totalNights, updatedAt: new Date() })
    .where(eq(trips.id, tripId));

  const lastIndex = segments.length - 1;
  for (const [index, segment] of segments.entries()) {
    const isLast = index === lastIndex;
    const needed = segment.nights + (isLast ? 1 : 0);
    const days = await tx
      .select()
      .from(tripDays)
      .where(eq(tripDays.segmentId, segment.id))
      .orderBy(asc(tripDays.dayIndex));
    if (days.length === needed) continue;

    // 最後一段原本就是最後一段時，最上面那天是「離開當天」：
    // 增減晚數時保留它並移到新的最後一天，增減的是它前面的一般日。
    const keepsDepartureDay =
      isLast && segment.id === previousLastSegmentId && days.length > 0;

    if (keepsDepartureDay) {
      const departure = days[days.length - 1];
      const regular = days.slice(0, -1);
      const regularNeeded = needed - 1;
      if (regular.length > regularNeeded) {
        await removeDays(tx, tripId, regular.slice(regularNeeded).map((d) => d.id));
      }
      await tx
        .update(tripDays)
        .set({ dayIndex: needed - 1 })
        .where(eq(tripDays.id, departure.id));
      for (let i = regular.length; i < regularNeeded; i++) {
        await insertDay(tx, segment.id, i);
      }
    } else if (days.length > needed) {
      await removeDays(tx, tripId, days.slice(needed).map((d) => d.id));
    } else {
      for (let i = days.length; i < needed; i++) {
        await insertDay(tx, segment.id, i);
      }
    }
  }
}

/**
 * 把指定日子底下的項目移到「未排入」的最後，依原本的日期與順序排列。
 * 在移除日子、版本或城市段之前呼叫，讓未排入區的順序有意義。
 */
async function unscheduleItems(
  tx: Tx,
  tripId: string,
  target: { dayIds: string[] } | { variantIds: string[] },
) {
  const ids = "dayIds" in target ? target.dayIds : target.variantIds;
  if (ids.length === 0) return;
  const rows = await tx
    .select({ id: items.id })
    .from(items)
    .innerJoin(dayVariants, eq(dayVariants.id, items.variantId))
    .innerJoin(tripDays, eq(tripDays.id, dayVariants.dayId))
    .where(
      and(
        eq(items.tripId, tripId),
        "dayIds" in target ? inArray(tripDays.id, ids) : inArray(dayVariants.id, ids),
      ),
    )
    .orderBy(asc(tripDays.dayIndex), desc(dayVariants.isPrimary), asc(items.order), asc(items.id));
  const [{ count }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(items)
    .where(and(eq(items.tripId, tripId), isNull(items.variantId)));
  for (const [offset, row] of rows.entries()) {
    await tx
      .update(items)
      .set({ variantId: null, order: count + offset })
      .where(eq(items.id, row.id));
  }
}

async function removeDays(tx: Tx, tripId: string, dayIds: string[]) {
  if (dayIds.length === 0) return;
  await unscheduleItems(tx, tripId, { dayIds });
  await tx.delete(tripDays).where(inArray(tripDays.id, dayIds));
}

async function insertDay(tx: Tx, segmentId: string, dayIndex: number) {
  const [day] = await tx.insert(tripDays).values({ segmentId, dayIndex }).returning();
  await tx.insert(dayVariants).values({ dayId: day.id, isPrimary: true, label: PRIMARY_LABEL });
  return day;
}

async function assertInvariants(tx: Tx, tripId: string) {
  const snapshot = await takeSnapshot(tx, tripId);
  if (!nightsMatchTotal(snapshot.trip.totalNights, snapshot.segments)) {
    throw new TripRuleError("各城市段晚數總和與行程總晚數不符");
  }
  const lastIndex = snapshot.segments.length - 1;
  for (const [index, segment] of snapshot.segments.entries()) {
    const expected = segment.nights + (index === lastIndex ? 1 : 0);
    const indexes = snapshot.days
      .filter((d) => d.segmentId === segment.id)
      .map((d) => d.dayIndex)
      .sort((a, b) => a - b);
    const contiguous = indexes.every((value, i) => value === i);
    if (indexes.length !== expected || !contiguous) {
      throw new TripRuleError("城市段的天數與晚數不符");
    }
  }
  for (const day of snapshot.days) {
    if (!hasExactlyOnePrimary(snapshot.variants.filter((v) => v.dayId === day.id))) {
      throw new TripRuleError("每天必須恰有一個主版本");
    }
  }
}

/** 檢查整趟行程是否符合不變條件；不符時丟出 TripRuleError。 */
export async function checkTrip(db: Db, tripId: string) {
  await db.transaction((tx) => assertInvariants(tx, tripId));
}

/** 把 zod 的驗證結果轉成可直接顯示的錯誤。 */
function parseOrThrow<T>(result: z.ZodSafeParseResult<T>): T {
  if (!result.success) {
    throw new TripRuleError(result.error.issues.map((i) => i.message).join("；"));
  }
  return result.data;
}

/** 項目或城市段引用的訂位與交通路線，必須屬於同一趟行程。 */
async function assertTripRefs(
  tx: Tx,
  tripId: string,
  refs: { bookingId?: string | null; arrival?: Arrival | null },
) {
  if (refs.bookingId) {
    const [row] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.id, refs.bookingId), eq(bookings.tripId, tripId)));
    if (!row) throw new TripRuleError("找不到這筆訂位");
  }
  const lineIds = [
    ...new Set((refs.arrival?.legs ?? []).flatMap((leg) => (leg.lineId ? [leg.lineId] : []))),
  ];
  if (lineIds.length) {
    const rows = await tx
      .select({ id: transitLines.id })
      .from(transitLines)
      .where(and(eq(transitLines.tripId, tripId), inArray(transitLines.id, lineIds)));
    if (rows.length !== lineIds.length) throw new TripRuleError("找不到這條交通路線");
  }
}

// ---------- 提案 ----------

/** 正在採用的提案。採用期間的每一筆修改紀錄都會記下提案識別碼，以便整批還原。 */
const proposalContext = new AsyncLocalStorage<string>();

/** 在「採用某個提案」的情境下執行修改（提案引擎使用）。 */
export function withinProposal<T>(proposalId: string, work: () => Promise<T>) {
  return proposalContext.run(proposalId, work);
}

// ---------- 修改的共同流程 ----------

type Action = { action: string } & Record<string, unknown>;

/**
 * 所有修改都走這裡：同一筆交易內先存快照，執行修改，同步每日，
 * 檢查不變條件，最後寫入修改紀錄。任何一步失敗，整筆取消。
 */
async function mutate<T>(
  db: Db,
  tripId: string,
  actorId: string,
  action: Action,
  change: (tx: Tx) => Promise<T>,
  options: { proposalId?: string } = {},
): Promise<T> {
  return db.transaction(async (tx) => {
    // 鎖住行程這一列，避免兩個人同時修改造成結構錯亂。
    await tx.execute(sql`select 1 from ${trips} where ${trips.id} = ${tripId} for update`);
    const before = await takeSnapshot(tx, tripId);
    const previousLast = before.segments[before.segments.length - 1]?.id;

    const result = await change(tx);

    await syncStructure(tx, tripId, previousLast);
    await assertInvariants(tx, tripId);
    await syncWishStatuses(tx, tripId, before.items);

    await tx.insert(changeLogs).values({
      tripId,
      actorId,
      proposalId: options.proposalId ?? proposalContext.getStore(),
      entity: "trip",
      entityId: tripId,
      before,
      after: action,
      // 用實際時間而非交易開始時間，確保紀錄的先後順序正確。
      at: sql`clock_timestamp()`,
    });
    await pruneUndoHistory(tx, tripId);
    return result;
  });
}

/**
 * 願望清單條目的狀態跟著行程走：有任何項目排在某一天，就是「已排入」；
 * 都沒有（被移到未排入或刪除）就回到「想去」。「去過」由使用者標記，不自動改。
 */
async function syncWishStatuses(tx: Tx, tripId: string, previousItems: { wishItemId: string | null }[]) {
  const current = await tx
    .select({ wishItemId: items.wishItemId })
    .from(items)
    .where(and(eq(items.tripId, tripId), sql`${items.wishItemId} is not null`));
  const wishIds = [
    ...new Set([...previousItems, ...current].flatMap((i) => (i.wishItemId ? [i.wishItemId] : []))),
  ];
  if (wishIds.length === 0) return;
  const scheduled = await tx
    .selectDistinct({ wishItemId: items.wishItemId })
    .from(items)
    .where(and(inArray(items.wishItemId, wishIds), sql`${items.variantId} is not null`));
  const scheduledIds = new Set(scheduled.map((r) => r.wishItemId));
  for (const wishId of wishIds) {
    await tx
      .update(wishItems)
      .set({ status: scheduledIds.has(wishId) ? "scheduled" : "open" })
      .where(and(eq(wishItems.id, wishId), sql`${wishItems.status} <> 'done'`));
  }
}

async function pruneUndoHistory(tx: Tx, tripId: string) {
  const keep = await tx
    .select({ id: changeLogs.id })
    .from(changeLogs)
    .where(eq(changeLogs.tripId, tripId))
    .orderBy(desc(changeLogs.at), desc(changeLogs.id))
    .limit(UNDO_DEPTH);
  if (keep.length < UNDO_DEPTH) return;
  await tx
    .update(changeLogs)
    .set({ before: null })
    .where(
      and(
        eq(changeLogs.tripId, tripId),
        notInArray(
          changeLogs.id,
          keep.map((k) => k.id),
        ),
      ),
    );
}

// ---------- 建立行程 ----------

export type NewTrip = {
  title: string;
  startDate: string;
  timezone: string;
  subtitle?: string;
  theme?: string;
  segments: { cityPlaceId: string; nights: number }[];
  /** 出發地機場與往返移動天數（見資料表說明）。 */
  travel?: { originAirport?: string | null; arriveOffsetDays?: number; homeOffsetDays?: number; outboundNote?: string | null; returnNote?: string | null };
};

export async function createTrip(db: Db, actorId: string, input: NewTrip) {
  if (input.segments.length === 0) throw new TripRuleError("行程至少要有一個城市段");
  if (input.segments.some((s) => !Number.isInteger(s.nights) || s.nights < 1)) {
    throw new TripRuleError("每個城市段至少一晚");
  }
  return db.transaction(async (tx) => {
    const totalNights = input.segments.reduce((sum, s) => sum + s.nights, 0);
    const [trip] = await tx
      .insert(trips)
      .values({
        title: input.title,
        subtitle: input.subtitle,
        theme: input.theme,
        startDate: input.startDate,
        timezone: input.timezone,
        totalNights,
        ...travelColumns(input.travel),
      })
      .returning();
    await tx.insert(tripMembers).values({ tripId: trip.id, userId: actorId, role: "owner" });
    await tx.insert(tripSegments).values(
      input.segments.map((s, order) => ({
        tripId: trip.id,
        order,
        cityPlaceId: s.cityPlaceId,
        nights: s.nights,
      })),
    );
    await syncStructure(tx, trip.id);
    await assertInvariants(tx, trip.id);
    return trip.id;
  });
}

const tripChanges = tripInput.pick({
  title: true,
  subtitle: true,
  theme: true,
  startDate: true,
  timezone: true,
  status: true,
  originAirport: true,
  arriveOffsetDays: true,
  homeOffsetDays: true,
  outboundNote: true,
  returnNote: true,
}).partial();

function travelColumns(travel: NewTrip["travel"]) {
  if (!travel) return {};
  const offset = (value: number | undefined) => {
    if (value === undefined) return undefined;
    if (!Number.isInteger(value) || value < 0 || value > 3) throw new TripRuleError("往返的移動天數必須是 0 到 3 天");
    return value;
  };
  return {
    originAirport: travel.originAirport?.trim().toUpperCase() || null,
    arriveOffsetDays: offset(travel.arriveOffsetDays),
    homeOffsetDays: offset(travel.homeOffsetDays),
    outboundNote: travel.outboundNote?.trim().slice(0, 300) || null,
    returnNote: travel.returnNote?.trim().slice(0, 300) || null,
  };
}

export type TripChanges = z.input<typeof tripChanges>;

/** 修改行程的名稱、主題、出發日、時區或狀態。改出發日時整趟行程一起平移。 */
export async function updateTrip(db: Db, tripId: string, actorId: string, changes: TripChanges) {
  const data = parseOrThrow(tripChanges.safeParse(changes));
  return mutate(db, tripId, actorId, { action: "update_trip", ...data }, async (tx) => {
    if (Object.keys(data).length === 0) return;
    await tx.update(trips).set({ ...data, updatedAt: new Date() }).where(eq(trips.id, tripId));
  });
}

// ---------- 城市段 ----------

export async function addSegment(
  db: Db,
  tripId: string,
  actorId: string,
  input: { cityPlaceId: string; nights: number; atOrder?: number },
) {
  if (!Number.isInteger(input.nights) || input.nights < 1) {
    throw new TripRuleError("每個城市段至少一晚");
  }
  return mutate(db, tripId, actorId, { action: "add_segment", ...input }, async (tx) => {
    const segments = await loadSegments(tx, tripId);
    const at = Math.min(Math.max(input.atOrder ?? segments.length, 0), segments.length);
    // 先把後面的段往後挪，空出位置。
    for (const segment of segments.filter((s) => s.order >= at)) {
      await tx
        .update(tripSegments)
        .set({ order: segment.order + 1 })
        .where(eq(tripSegments.id, segment.id));
    }
    const [created] = await tx
      .insert(tripSegments)
      .values({ tripId, order: at, cityPlaceId: input.cityPlaceId, nights: input.nights })
      .returning();
    return created.id;
  });
}

async function segmentOf(tx: Tx, tripId: string, segmentId: string) {
  const [segment] = await tx
    .select()
    .from(tripSegments)
    .where(and(eq(tripSegments.id, segmentId), eq(tripSegments.tripId, tripId)));
  if (!segment) throw new TripRuleError("找不到這個城市段");
  return segment;
}

/** 調整晚數。後面城市段的內容整段平移；減少時被擠掉的項目回到未排入。 */
export async function setSegmentNights(
  db: Db,
  tripId: string,
  actorId: string,
  segmentId: string,
  nights: number,
) {
  if (!Number.isInteger(nights) || nights < 1) throw new TripRuleError("每個城市段至少一晚");
  return mutate(db, tripId, actorId, { action: "set_segment_nights", segmentId, nights }, async (tx) => {
    await segmentOf(tx, tripId, segmentId);
    await tx.update(tripSegments).set({ nights }).where(eq(tripSegments.id, segmentId));
  });
}

export async function removeSegment(db: Db, tripId: string, actorId: string, segmentId: string) {
  return mutate(db, tripId, actorId, { action: "remove_segment", segmentId }, async (tx) => {
    await segmentOf(tx, tripId, segmentId);
    const segments = await loadSegments(tx, tripId);
    if (segments.length === 1) throw new TripRuleError("行程至少要有一個城市段");
    const days = await tx
      .select({ id: tripDays.id })
      .from(tripDays)
      .where(eq(tripDays.segmentId, segmentId));
    await removeDays(tx, tripId, days.map((d) => d.id));
    await tx.delete(tripSegments).where(eq(tripSegments.id, segmentId));
  });
}

export async function moveSegment(
  db: Db,
  tripId: string,
  actorId: string,
  segmentId: string,
  toOrder: number,
) {
  return mutate(db, tripId, actorId, { action: "move_segment", segmentId, toOrder }, async (tx) => {
    await segmentOf(tx, tripId, segmentId);
    const segments = await loadSegments(tx, tripId);
    const ordered = segments.filter((s) => s.id !== segmentId);
    const target = Math.min(Math.max(toOrder, 0), ordered.length);
    ordered.splice(target, 0, segments.find((s) => s.id === segmentId)!);
    for (const [order, segment] of ordered.entries()) {
      await tx.update(tripSegments).set({ order }).where(eq(tripSegments.id, segment.id));
    }
  });
}

/**
 * 總天數固定，把晚數從一個城市段挪給另一個（例如機票日期已定，只調配兩城市的停留）。
 * 兩段之間的城市段日期會跟著平移；被縮短的城市段，多出來的那幾天的項目回到未排入。
 */
export async function transferNights(
  db: Db,
  tripId: string,
  actorId: string,
  input: { fromSegmentId: string; toSegmentId: string; nights: number },
) {
  const { fromSegmentId, toSegmentId, nights } = input;
  if (!Number.isInteger(nights) || nights < 1) throw new TripRuleError("至少要調配一晚");
  if (fromSegmentId === toSegmentId) throw new TripRuleError("請選擇兩個不同的城市段");
  return mutate(db, tripId, actorId, { action: "transfer_nights", ...input }, async (tx) => {
    const from = await segmentOf(tx, tripId, fromSegmentId);
    const to = await segmentOf(tx, tripId, toSegmentId);
    if (from.nights - nights < 1) {
      throw new TripRuleError(`這個城市段只有 ${from.nights} 晚，最多能調出 ${from.nights - 1} 晚`);
    }
    await tx.update(tripSegments).set({ nights: from.nights - nights }).where(eq(tripSegments.id, from.id));
    await tx.update(tripSegments).set({ nights: to.nights + nights }).where(eq(tripSegments.id, to.id));
  });
}

export type SegmentChanges = {
  cityPlaceId?: string;
  arrival?: Arrival | null;
  note?: string | null;
  suggestedNightsMin?: number | null;
  suggestedNightsMax?: number | null;
  suggestionReason?: string | null;
};

/** 修改城市段的城市、抵達方式、備註或建議天數。晚數請用 setSegmentNights 或 transferNights。 */
export async function updateSegment(
  db: Db,
  tripId: string,
  actorId: string,
  segmentId: string,
  changes: SegmentChanges,
) {
  const arrival =
    changes.arrival == null ? changes.arrival : parseOrThrow(arrivalSchema.safeParse(changes.arrival));
  return mutate(db, tripId, actorId, { action: "update_segment", segmentId }, async (tx) => {
    const current = await segmentOf(tx, tripId, segmentId);
    const min = changes.suggestedNightsMin === undefined ? current.suggestedNightsMin : changes.suggestedNightsMin;
    const max = changes.suggestedNightsMax === undefined ? current.suggestedNightsMax : changes.suggestedNightsMax;
    if (min != null && max != null && min > max) {
      throw new TripRuleError("建議天數的下限不可大於上限");
    }
    await assertTripRefs(tx, tripId, { arrival });
    const values = { ...changes, ...(arrival !== undefined ? { arrival } : {}) };
    if (Object.keys(values).length === 0) return;
    await tx.update(tripSegments).set(values).where(eq(tripSegments.id, segmentId));
  });
}

// ---------- 每日 ----------

/**
 * 寫入某天的天氣。天氣是外部取得的資料，不列入修改紀錄，也不能還原；
 * 但還原整趟行程時，天氣會跟著回到快照當時的值。
 */
export async function setDayWeather(
  db: Db,
  tripId: string,
  dayId: string,
  weather: z.input<typeof weatherSnapshotSchema> | null,
) {
  const data = weather === null ? null : parseOrThrow(weatherSnapshotSchema.safeParse(weather));
  await db.transaction(async (tx) => {
    await dayOf(tx, tripId, dayId);
    await tx.update(tripDays).set({ weather: data }).where(eq(tripDays.id, dayId));
  });
}

// ---------- 備案版本 ----------

async function variantOf(tx: Tx, tripId: string, variantId: string) {
  const [row] = await tx
    .select({ variant: dayVariants })
    .from(dayVariants)
    .innerJoin(tripDays, eq(tripDays.id, dayVariants.dayId))
    .innerJoin(tripSegments, eq(tripSegments.id, tripDays.segmentId))
    .where(and(eq(dayVariants.id, variantId), eq(tripSegments.tripId, tripId)));
  if (!row) throw new TripRuleError("找不到這個版本");
  return row.variant;
}

async function dayOf(tx: Tx, tripId: string, dayId: string) {
  const [row] = await tx
    .select({ day: tripDays })
    .from(tripDays)
    .innerJoin(tripSegments, eq(tripSegments.id, tripDays.segmentId))
    .where(and(eq(tripDays.id, dayId), eq(tripSegments.tripId, tripId)));
  if (!row) throw new TripRuleError("找不到這一天");
  return row.day;
}

export async function addVariant(
  db: Db,
  tripId: string,
  actorId: string,
  dayId: string,
  input: { label: string; title?: string; localTitle?: string; summary?: string; condition?: string },
) {
  if (!input.label.trim()) throw new TripRuleError("版本需要名稱");
  return mutate(db, tripId, actorId, { action: "add_variant", dayId, ...input }, async (tx) => {
    await dayOf(tx, tripId, dayId);
    const [created] = await tx
      .insert(dayVariants)
      .values({ dayId, isPrimary: false, ...input })
      .returning();
    return created.id;
  });
}

/** 把某個版本切換為主版本（例如旅途中決定改走備案）。 */
export async function setPrimaryVariant(db: Db, tripId: string, actorId: string, variantId: string) {
  return mutate(db, tripId, actorId, { action: "set_primary_variant", variantId }, async (tx) => {
    const variant = await variantOf(tx, tripId, variantId);
    await tx.update(dayVariants).set({ isPrimary: false }).where(eq(dayVariants.dayId, variant.dayId));
    await tx.update(dayVariants).set({ isPrimary: true }).where(eq(dayVariants.id, variantId));
  });
}

/** 移除備案版本。底下的項目回到未排入。主版本不能移除。 */
export async function removeVariant(db: Db, tripId: string, actorId: string, variantId: string) {
  return mutate(db, tripId, actorId, { action: "remove_variant", variantId }, async (tx) => {
    const variant = await variantOf(tx, tripId, variantId);
    if (variant.isPrimary) throw new TripRuleError("主版本不能移除，請先把另一個版本設為主版本");
    await unscheduleItems(tx, tripId, { variantIds: [variantId] });
    await tx.delete(dayVariants).where(eq(dayVariants.id, variantId));
  });
}

/** 修改版本的名稱、當日標題（含當地語言標題）、說明或適用條件。 */
export async function updateVariant(
  db: Db,
  tripId: string,
  actorId: string,
  variantId: string,
  changes: {
    label?: string;
    title?: string | null;
    localTitle?: string | null;
    summary?: string | null;
    condition?: string | null;
  },
) {
  if (changes.label !== undefined && !changes.label.trim()) throw new TripRuleError("版本需要名稱");
  return mutate(db, tripId, actorId, { action: "update_variant", variantId }, async (tx) => {
    await variantOf(tx, tripId, variantId);
    if (Object.keys(changes).length === 0) return;
    await tx.update(dayVariants).set(changes).where(eq(dayVariants.id, variantId));
  });
}

// ---------- 項目 ----------

export type NewItem = Omit<z.input<typeof itemInput>, "tripId" | "order" | "updatedBy">;

async function itemOf(tx: Tx, tripId: string, itemId: string) {
  const [item] = await tx
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.tripId, tripId)));
  if (!item) throw new TripRuleError("找不到這個項目");
  return item;
}

async function siblings(tx: Tx, tripId: string, variantId: string | null) {
  return tx
    .select()
    .from(items)
    .where(
      and(
        eq(items.tripId, tripId),
        variantId === null ? isNull(items.variantId) : eq(items.variantId, variantId),
      ),
    )
    .orderBy(asc(items.order), asc(items.id));
}

async function renumber(tx: Tx, ordered: { id: string; order: number }[]) {
  for (const [order, item] of ordered.entries()) {
    if (item.order !== order) {
      await tx.update(items).set({ order }).where(eq(items.id, item.id));
    }
  }
}

function parseItem(tripId: string, input: unknown) {
  const parsed = itemInput.safeParse({ ...(input as object), tripId });
  if (!parsed.success) {
    throw new TripRuleError(parsed.error.issues.map((i) => i.message).join("；"));
  }
  return parsed.data;
}

/** 新增項目，加在所屬版本（或未排入區）的最後。 */
export async function addItem(db: Db, tripId: string, actorId: string, input: NewItem) {
  const data = parseItem(tripId, input);
  return mutate(db, tripId, actorId, { action: "add_item", title: data.title }, async (tx) => {
    const variantId = data.variantId ?? null;
    if (variantId) await variantOf(tx, tripId, variantId);
    await assertTripRefs(tx, tripId, data);
    const existing = await siblings(tx, tripId, variantId);
    const [created] = await tx
      .insert(items)
      .values({ ...data, variantId, order: existing.length, updatedBy: actorId })
      .returning();
    return created.id;
  });
}

/** 修改項目的欄位：未提供的不改，值為 null 的清除。 */
export type ItemChanges = { [K in keyof Omit<NewItem, "variantId">]?: NewItem[K] | null };

export async function updateItem(
  db: Db,
  tripId: string,
  actorId: string,
  itemId: string,
  changes: ItemChanges,
) {
  return mutate(db, tripId, actorId, { action: "update_item", itemId }, async (tx) => {
    const current = await itemOf(tx, tripId, itemId);
    // 合併後整筆重新驗證，確保修改後仍符合規則（例如入住只能用在住宿項目）。
    // 值為 null 的欄位代表清除。
    const base: Record<string, unknown> = { ...stripNulls(current), ...stripNulls(changes) };
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) delete base[key];
    }
    const merged = parseItem(tripId, base);
    const {
      title, description, kind, isKey, time, placeId, choicePlaceIds,
      bookingId, lodgingAction, wishItemId, arrival, source,
    } = merged;
    await assertTripRefs(tx, tripId, merged);
    await tx
      .update(items)
      .set({
        title, kind, source,
        isKey: isKey ?? false,
        description: description ?? null,
        time: time ?? null,
        placeId: placeId ?? null,
        choicePlaceIds: choicePlaceIds ?? null,
        bookingId: bookingId ?? null,
        lodgingAction: lodgingAction ?? null,
        wishItemId: wishItemId ?? null,
        arrival: arrival ?? null,
        updatedAt: new Date(),
        updatedBy: actorId,
      })
      .where(eq(items.id, itemId));
  });
}

/**
 * 補記的 AI 整理（#122）在既有項目上確認後：項目還沒有地點時設定地點；說明空著就填入，
 * 已有說明就接在後面（不覆蓋）。是一般的修改，可以還原。
 */
export async function addItemDetails(
  db: Db,
  tripId: string,
  actorId: string,
  itemId: string,
  input: { placeId?: string | null; description?: string | null },
) {
  const current = await db.transaction((tx) => itemOf(tx, tripId, itemId));
  const extra = input.description?.trim() ?? "";
  const description =
    !extra || current.description?.includes(extra) ? undefined : current.description?.trim() ? `${current.description.trim()}\n\n${extra}` : extra;
  const placeId = !current.placeId && input.placeId ? input.placeId : undefined;
  if (description === undefined && placeId === undefined) return false;
  await updateItem(db, tripId, actorId, itemId, {
    ...(description !== undefined ? { description: description.slice(0, 4000) } : {}),
    ...(placeId ? { placeId } : {}),
  });
  return true;
}

function stripNulls<T extends Record<string, unknown>>(row: T) {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
}

export async function removeItem(db: Db, tripId: string, actorId: string, itemId: string) {
  return mutate(db, tripId, actorId, { action: "remove_item", itemId }, async (tx) => {
    const item = await itemOf(tx, tripId, itemId);
    if ((await recordedItemIds(tx, [itemId])).size) {
      throw new TripRuleError("這個項目已有旅途記錄，不能刪除；可以在記錄中標記為跳過");
    }
    await tx.delete(items).where(eq(items.id, itemId));
    await renumber(tx, await siblings(tx, tripId, item.variantId));
  });
}

/** 搬移項目到某個版本的指定位置；`toVariantId` 為 null 代表移到未排入。 */
export async function moveItem(
  db: Db,
  tripId: string,
  actorId: string,
  itemId: string,
  toVariantId: string | null,
  toIndex?: number,
  /** 一併改時間（例如拖到另一個時段）；同一步完成，還原一次即可。未提供表示不改，null 表示清除。 */
  options: { time?: ItemTime | null } = {},
) {
  const time = options.time ? itemTimeSchema.safeParse(options.time) : null;
  if (time && !time.success) throw new TripRuleError("時間格式不正確");
  return mutate(db, tripId, actorId, { action: "move_item", itemId, toVariantId, toIndex }, async (tx) => {
    const item = await itemOf(tx, tripId, itemId);
    if (toVariantId) await variantOf(tx, tripId, toVariantId);
    const fromVariantId = item.variantId;
    if (options.time !== undefined) {
      await tx.update(items).set({ time: time?.success ? time.data : null }).where(eq(items.id, itemId));
    }

    const target = (await siblings(tx, tripId, toVariantId)).filter((i) => i.id !== itemId);
    const index = Math.min(Math.max(toIndex ?? target.length, 0), target.length);
    target.splice(index, 0, item);

    await tx
      .update(items)
      .set({ variantId: toVariantId, updatedAt: new Date(), updatedBy: actorId })
      .where(eq(items.id, itemId));
    // 排序以記憶中的新順序為準，逐筆寫回。
    for (const [order, row] of target.entries()) {
      await tx.update(items).set({ order }).where(eq(items.id, row.id));
    }
    if (fromVariantId !== toVariantId) {
      await renumber(tx, await siblings(tx, tripId, fromVariantId));
    }
  });
}

// ---------- 旅途記錄（里程碑三 T25） ----------
//
// 一筆是一個人在一個項目上的一次記錄。不在還原快照內、不寫修改紀錄，
// 還原規劃不會影響記錄；有記錄的項目不能被刪除（含還原與提案造成的刪除）。
// 誰可以修改或刪除哪一筆由權限模組判斷（assertCanChangeRecord），這裡不判斷。

export type NewRecord = z.input<typeof recordInput>;
export type RecordChanges = {
  status?: "as_planned" | "changed" | "skipped" | null;
  chosenPlaceId?: string | null;
  note?: string | null;
};

/** 記錄的時刻不能晚於現在太多（手機時間可能略有誤差）。 */
const RECORD_CLOCK_SKEW_MS = 10 * 60 * 1000;

async function recordedItemIds(tx: Tx, itemIds: string[]) {
  if (!itemIds.length) return new Set<string>();
  const rows = await tx
    .selectDistinct({ itemId: itemRecords.itemId })
    .from(itemRecords)
    .where(inArray(itemRecords.itemId, itemIds));
  return new Set(rows.map((r) => r.itemId));
}

function parseRecord(input: unknown) {
  const data = parseOrThrow(recordInput.safeParse(input));
  const note = data.note ? data.note : undefined;
  if (data.recordedAt && data.recordedAt.getTime() > Date.now() + RECORD_CLOCK_SKEW_MS) {
    throw new TripRuleError("記錄時間不能晚於現在");
  }
  return { ...data, note, chosenPlaceId: data.chosenPlaceId ?? undefined };
}

function assertRecordContent(
  record: { status?: string | null; chosenPlaceId?: string | null; note?: string | null },
  hasPhotos = false,
) {
  if (!record.status && !record.chosenPlaceId && !record.note && !hasPhotos) {
    throw new TripRuleError("請選擇狀態、實際去的地點，或寫一段短文");
  }
}

function assertChosenPlace(item: typeof items.$inferSelect, chosenPlaceId: string | null | undefined) {
  if (!chosenPlaceId) return;
  const options = item.choicePlaceIds ?? [];
  if (!options.includes(chosenPlaceId)) {
    throw new TripRuleError("實際去的地點必須是這個項目的候選地點之一");
  }
}

async function recordableItem(tx: Tx, tripId: string, itemId: string) {
  const item = await itemOf(tx, tripId, itemId);
  if (item.kind === "note") throw new TripRuleError("提醒不需要打卡");
  return item;
}

/**
 * 在項目上新增一筆記錄。可帶手機端產生的識別碼：同一個人重送同一筆時
 * 直接回傳原本的識別碼，不會重複（離線記錄重送用）。
 */
export async function addRecord(db: Db, tripId: string, actorId: string, itemId: string, input: NewRecord) {
  const data = parseRecord(input);
  assertRecordContent(data);
  return db.transaction(async (tx) => {
    if (data.id) {
      const existing = await existingRecord(tx, data.id, tripId, actorId);
      if (existing) return existing;
    }
    const item = await recordableItem(tx, tripId, itemId);
    assertChosenPlace(item, data.chosenPlaceId);
    const [created] = await tx
      .insert(itemRecords)
      .values({ ...data, tripId, itemId, recordedBy: actorId })
      .returning({ id: itemRecords.id });
    return created.id;
  });
}

/** 已存在的同一筆記錄（重送）回傳識別碼；識別碼被別人或別的行程用掉時拒絕。 */
async function existingRecord(tx: Tx, recordId: string, tripId: string, actorId: string) {
  const [row] = await tx
    .select({ id: itemRecords.id, tripId: itemRecords.tripId, recordedBy: itemRecords.recordedBy })
    .from(itemRecords)
    .where(eq(itemRecords.id, recordId));
  if (!row) return null;
  if (row.tripId !== tripId || row.recordedBy !== actorId) throw new TripRuleError("記錄識別碼重複");
  return row.id;
}

async function recordOf(tx: Tx, tripId: string, recordId: string) {
  const [row] = await tx
    .select()
    .from(itemRecords)
    .where(and(eq(itemRecords.id, recordId), eq(itemRecords.tripId, tripId)));
  if (!row) throw new TripRuleError("找不到這筆記錄");
  return row;
}

/** 修改記錄：未提供的不改，值為 null 的清除。補記時的「計畫外」狀態不能改。 */
export async function updateRecord(db: Db, tripId: string, recordId: string, changes: RecordChanges) {
  return db.transaction(async (tx) => {
    const current = await recordOf(tx, tripId, recordId);
    const unplanned = current.status === "unplanned";
    if (unplanned && changes.status !== undefined) throw new TripRuleError("補記的計畫外項目不能改狀態");
    const parsed = parseRecord({
      status: unplanned ? undefined : ((changes.status === undefined ? current.status : changes.status) ?? undefined),
      chosenPlaceId: (changes.chosenPlaceId === undefined ? current.chosenPlaceId : changes.chosenPlaceId) ?? undefined,
      note: (changes.note === undefined ? current.note : changes.note) ?? undefined,
    });
    const next = {
      status: unplanned ? ("unplanned" as const) : (parsed.status ?? null),
      chosenPlaceId: parsed.chosenPlaceId ?? null,
      note: parsed.note ?? null,
    };
    assertRecordContent(next, (await photoRowsOf(tx, [recordId])).length > 0);
    assertChosenPlace(await itemOf(tx, tripId, current.itemId), next.chosenPlaceId);
    await tx.update(itemRecords).set({ ...next, updatedAt: new Date() }).where(eq(itemRecords.id, recordId));
  });
}

/** 刪除記錄與它的照片；回傳照片在儲存空間的鍵，由呼叫端刪除檔案。 */
export async function removeRecord(db: Db, tripId: string, recordId: string): Promise<string[]> {
  return db.transaction(async (tx) => {
    await recordOf(tx, tripId, recordId);
    const attached = await photoRowsOf(tx, [recordId]);
    if (attached.length) {
      await clearCovers(tx, attached.map((p) => p.id));
      await tx.delete(photos).where(inArray(photos.id, attached.map((p) => p.id)));
    }
    await tx.delete(itemRecords).where(eq(itemRecords.id, recordId));
    return attached.flatMap((p) => [p.storageKey, p.thumbKey]);
  });
}

// ---------- 照片（里程碑三 T27） ----------
//
// 照片一律屬於一筆記錄（photo.record_id），記錄屬於一個項目。檔案由呼叫端先存到儲存空間
// （src/photos/service.ts），這裡只寫資料列並檢查容量上限；不在還原快照內。

async function photoRowsOf(tx: Tx, recordIds: string[]) {
  if (!recordIds.length) return [];
  return tx.select().from(photos).where(inArray(photos.recordId, recordIds));
}

export type NewPhoto = {
  /** 手機端產生的照片識別碼：重送同一張時不重複（離線記錄 T28）。 */
  id?: string;
  /**
   * 加到自己的哪一筆記錄；未提供時新增一筆只有照片的記錄。
   * 識別碼還不存在時以它新增（離線時同一批照片先約定好記錄識別碼）。
   */
  recordId?: string;
  storageKey: string;
  thumbKey: string;
  width: number;
  height: number;
  bytes: number;
  takenAt?: Date;
};

export class StorageQuotaError extends TripRuleError {
  constructor(public readonly limitMb: number) {
    super(`這趟行程的照片已達容量上限（${limitMb} MB），請先刪除一些照片，或請管理者調整上限`);
    this.name = "StorageQuotaError";
  }
}

/** 這趟行程的照片已用多少位元組。 */
export async function tripPhotoBytes(db: Db | Tx, tripId: string) {
  const [row] = await db
    .select({ used: sql<string>`coalesce(sum(${photos.bytes}), 0)` })
    .from(photos)
    .where(eq(photos.tripId, tripId));
  return Number(row.used);
}

/** 已存在的同一張照片（重送）；識別碼被別人或別的行程用掉時拒絕。 */
export async function existingPhoto(db: Db | Tx, photoId: string, tripId: string, actorId: string) {
  const [row] = await db
    .select({ id: photos.id, tripId: photos.tripId, uploaderId: photos.uploaderId, recordId: photos.recordId })
    .from(photos)
    .where(eq(photos.id, photoId));
  if (!row) return null;
  if (row.tripId !== tripId || row.uploaderId !== actorId) throw new TripRuleError("照片識別碼重複");
  return { photoId: row.id, recordId: row.recordId ?? "" };
}

/**
 * 在項目上加一張照片。容量檢查與寫入在同一筆交易、鎖住行程，同時上傳也不會超過上限。
 * 回傳照片與記錄的識別碼（第一張建立的記錄，之後同一批可帶 recordId 加進去）。
 * 帶同一個照片識別碼重送時回傳原本的照片，duplicate 為 true（呼叫端刪掉這次存的檔案）。
 */
export async function addPhoto(
  db: Db,
  tripId: string,
  actorId: string,
  itemId: string,
  photo: NewPhoto,
  limitMb: number,
): Promise<{ photoId: string; recordId: string; duplicate?: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from ${trips} where ${trips.id} = ${tripId} for update`);
    if (photo.id) {
      const existing = await existingPhoto(tx, photo.id, tripId, actorId);
      if (existing) return { ...existing, duplicate: true };
    }
    await recordableItem(tx, tripId, itemId);
    if ((await tripPhotoBytes(tx, tripId)) + photo.bytes > limitMb * 1024 * 1024) throw new StorageQuotaError(limitMb);

    let recordId = photo.recordId;
    const [record] = recordId ? await tx.select().from(itemRecords).where(eq(itemRecords.id, recordId)) : [];
    if (record) {
      if (record.tripId !== tripId || record.itemId !== itemId || record.recordedBy !== actorId) {
        throw new TripRuleError("只能把照片加到自己在這個項目的記錄");
      }
    } else {
      [{ id: recordId }] = await tx
        .insert(itemRecords)
        .values({ id: recordId, tripId, itemId, recordedBy: actorId })
        .returning({ id: itemRecords.id });
    }
    const [created] = await tx
      .insert(photos)
      .values({
        id: photo.id,
        tripId,
        itemId,
        recordId,
        uploaderId: actorId,
        storageKey: photo.storageKey,
        thumbKey: photo.thumbKey,
        width: photo.width,
        height: photo.height,
        bytes: photo.bytes,
        takenAt: photo.takenAt,
      })
      .returning({ id: photos.id });
    return { photoId: created.id, recordId: recordId! };
  });
}

/**
 * 刪除一張照片；記錄因此什麼都沒有時一併刪除。回傳儲存空間的鍵，由呼叫端刪除檔案。
 */
export async function removePhoto(db: Db, tripId: string, photoId: string): Promise<string[]> {
  return db.transaction(async (tx) => {
    const [photo] = await tx
      .select()
      .from(photos)
      .where(and(eq(photos.id, photoId), eq(photos.tripId, tripId)));
    if (!photo) throw new TripRuleError("找不到這張照片");
    await clearCovers(tx, [photoId]);
    await tx.delete(photos).where(eq(photos.id, photoId));
    if (photo.recordId) {
      const [record] = await tx.select().from(itemRecords).where(eq(itemRecords.id, photo.recordId));
      const empty = record && !record.status && !record.chosenPlaceId && !record.note;
      if (empty && (await photoRowsOf(tx, [record.id])).length === 0) {
        await tx.delete(itemRecords).where(eq(itemRecords.id, record.id));
      }
    }
    return [photo.storageKey, photo.thumbKey];
  });
}

/** 照片刪除時，用它當封面的景點卡改回示意圖（T29）。 */
async function clearCovers(tx: Tx, photoIds: string[]) {
  await tx.update(tripPlaces).set({ coverPhotoId: null }).where(inArray(tripPlaces.coverPhotoId, photoIds));
}

/**
 * 在某地點拍的照片（T29）：照片所在項目的地點，或記錄中「實際去了」的候選地點。
 * 景點卡改用自己的照片時從這裡選。
 */
export async function placePhotoIds(db: Db | Tx, tripId: string, placeId: string) {
  const rows = await db
    .select({ id: photos.id })
    .from(photos)
    .leftJoin(items, eq(items.id, photos.itemId))
    .leftJoin(itemRecords, eq(itemRecords.id, photos.recordId))
    .where(and(eq(photos.tripId, tripId), or(eq(items.placeId, placeId), eq(itemRecords.chosenPlaceId, placeId))))
    .orderBy(asc(photos.takenAt), asc(photos.createdAt), asc(photos.id));
  return rows.map((r) => r.id);
}

/** 景點卡改用自己拍的照片，或傳 null 改回示意圖（T29）。照片必須是在這個地點拍的。 */
export async function setPlaceCover(db: Db, tripId: string, placeId: string, photoId: string | null) {
  await db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    if (photoId && !(await placePhotoIds(tx, tripId, placeId)).includes(photoId)) {
      throw new TripRuleError("只能用在這個地點拍的照片");
    }
    await tx
      .insert(tripPlaces)
      .values({ tripId, placeId, coverPhotoId: photoId, source: "user" })
      .onConflictDoUpdate({ target: [tripPlaces.tripId, tripPlaces.placeId], set: { coverPhotoId: photoId } });
  });
}

export type UnplannedItem = {
  variantId: string;
  kind: NewItem["kind"];
  title: string;
  time?: ItemTime;
  placeId?: string;
  /** 說明（AI 整理後由使用者確認，#122）。 */
  description?: string;
  /** 第一筆記錄（狀態固定為計畫外）。 */
  record?: Omit<NewRecord, "status">;
};

/**
 * 補記計畫外的項目：在某一天的版本最後加一個項目，並寫入第一筆記錄（計畫外）。
 * 項目本身是一般的修改（可還原），但有了記錄之後，會刪掉它的還原會被擋下。
 * 帶同一個記錄識別碼重送時，回傳原本的項目，不重複建立。
 */
export async function addUnplannedItem(db: Db, tripId: string, actorId: string, input: UnplannedItem) {
  const record = parseRecord({ ...input.record, status: undefined });
  if (input.kind === "note") throw new TripRuleError("提醒不需要補記");
  if (record.id) {
    const repeated = await db.transaction(async (tx) => {
      const id = await existingRecord(tx, record.id!, tripId, actorId);
      if (!id) return null;
      const [row] = await tx.select({ itemId: itemRecords.itemId }).from(itemRecords).where(eq(itemRecords.id, id));
      return row.itemId;
    });
    if (repeated) return repeated;
  }
  const data = parseItem(tripId, {
    variantId: input.variantId,
    kind: input.kind,
    title: input.title,
    description: input.description || undefined,
    time: input.time,
    placeId: input.placeId,
    source: "user",
  });
  return mutate(db, tripId, actorId, { action: "add_unplanned_item", title: data.title }, async (tx) => {
    await variantOf(tx, tripId, input.variantId);
    const existing = await siblings(tx, tripId, input.variantId);
    const [created] = await tx
      .insert(items)
      .values({ ...data, variantId: input.variantId, order: existing.length, updatedBy: actorId })
      .returning({ id: items.id });
    await tx.insert(itemRecords).values({
      ...record,
      chosenPlaceId: undefined,
      status: "unplanned",
      tripId,
      itemId: created.id,
      recordedBy: actorId,
    });
    return created.id;
  });
}

/**
 * 刪除補記的計畫外項目（#124）：連同它的記錄與照片一起刪，回傳要從儲存空間刪掉的檔案。
 * 只限補記建立的項目（有一筆「計畫外」記錄）；行程原本的項目有記錄時仍不能刪。
 * 項目刪除可以還原，但記錄與照片不在快照內，還原回來的項目沒有記錄。
 */
export async function removeUnplannedItem(db: Db, tripId: string, actorId: string, itemId: string): Promise<string[]> {
  return mutate(db, tripId, actorId, { action: "remove_unplanned_item", itemId }, async (tx) => {
    const item = await itemOf(tx, tripId, itemId);
    const records = await tx.select({ id: itemRecords.id, status: itemRecords.status }).from(itemRecords).where(eq(itemRecords.itemId, itemId));
    if (!records.some((r) => r.status === "unplanned")) throw new TripRuleError("只有補記的計畫外項目可以在這裡刪除");
    const attached = await photoRowsOf(tx, records.map((r) => r.id));
    if (attached.length) {
      await clearCovers(tx, attached.map((p) => p.id));
      await tx.delete(photos).where(inArray(photos.id, attached.map((p) => p.id)));
    }
    await tx.delete(itemRecords).where(eq(itemRecords.itemId, itemId));
    await tx.delete(items).where(eq(items.id, itemId));
    await renumber(tx, await siblings(tx, tripId, item.variantId));
    return attached.flatMap((p) => [p.storageKey, p.thumbKey]);
  });
}

// ---------- 行程附屬資料：交通路線、行程資訊、景點卡、訂位 ----------
//
// 這些資料不在還原快照內：修改不寫入修改紀錄，也不能以 undoLast 還原。
// 項目與城市段可以引用它們，所以要先建立。

async function assertTripExists(tx: Tx, tripId: string) {
  const [row] = await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId));
  if (!row) throw new TripRuleError("找不到這趟行程");
}

export async function addTransitLine(
  db: Db,
  tripId: string,
  input: Omit<z.input<typeof transitLineInput>, "tripId">,
) {
  const data = parseOrThrow(transitLineInput.safeParse({ ...input, tripId }));
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const [row] = await tx.insert(transitLines).values(data).returning();
    return row.id;
  });
}

/** 新增一個行程資訊區塊，排在最後。 */
export async function addTipSection(
  db: Db,
  tripId: string,
  input: Omit<z.input<typeof tipSectionInput>, "tripId" | "order">,
) {
  const data = parseOrThrow(tipSectionInput.safeParse({ ...input, tripId, order: 0 }));
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(tipSections)
      .where(eq(tipSections.tripId, tripId));
    const [row] = await tx.insert(tipSections).values({ ...data, order: count }).returning();
    return row.id;
  });
}

const tipSectionChanges = tipSectionInput.pick({ title: true, localTitle: true, lead: true, items: true }).partial();

async function tipSectionsOf(tx: Tx, tripId: string) {
  return tx.select().from(tipSections).where(eq(tipSections.tripId, tripId)).orderBy(asc(tipSections.order));
}

async function findTipSection(tx: Tx, tripId: string, sectionId: string) {
  const [row] = await tx
    .select()
    .from(tipSections)
    .where(and(eq(tipSections.id, sectionId), eq(tipSections.tripId, tripId)));
  if (!row) throw new TripRuleError("找不到這個行程資訊區塊");
  return row;
}

/** 修改行程資訊區塊的標題、引言與條目。 */
export async function updateTipSection(
  db: Db,
  tripId: string,
  sectionId: string,
  input: z.input<typeof tipSectionChanges>,
) {
  const data = parseOrThrow(tipSectionChanges.safeParse(input));
  await db.transaction(async (tx) => {
    await findTipSection(tx, tripId, sectionId);
    await tx.update(tipSections).set(data).where(eq(tipSections.id, sectionId));
  });
}

/** 刪除行程資訊區塊，其後的區塊往前遞補。 */
export async function removeTipSection(db: Db, tripId: string, sectionId: string) {
  await db.transaction(async (tx) => {
    await findTipSection(tx, tripId, sectionId);
    await tx.delete(tipSections).where(eq(tipSections.id, sectionId));
    const rest = await tipSectionsOf(tx, tripId);
    for (const [order, row] of rest.entries()) {
      if (row.order !== order) await tx.update(tipSections).set({ order }).where(eq(tipSections.id, row.id));
    }
  });
}

/** 把行程資訊區塊往前（-1）或往後（+1）移一格；已在最前或最後時不變。 */
export async function moveTipSection(db: Db, tripId: string, sectionId: string, direction: -1 | 1) {
  await db.transaction(async (tx) => {
    await findTipSection(tx, tripId, sectionId);
    const rows = await tipSectionsOf(tx, tripId);
    const from = rows.findIndex((r) => r.id === sectionId);
    const to = from + direction;
    if (to < 0 || to >= rows.length) return;
    const ordered = [...rows];
    [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
    for (const [order, row] of ordered.entries()) {
      if (row.order !== order) await tx.update(tipSections).set({ order }).where(eq(tipSections.id, row.id));
    }
  });
}

// ---------- 分享連結（T19） ----------

function cleanShareLabel(label: string | undefined) {
  const text = (label ?? "").trim();
  if (text.length > 40) throw new TripRuleError("分享連結的名稱最多 40 個字");
  return text;
}

function cleanRevealFields(fields: readonly string[] | undefined): SensitiveField[] {
  const parsed = revealFieldsSchema.safeParse([...new Set(fields ?? [])]);
  if (!parsed.success) throw new TripRuleError("開放的欄位不正確");
  return parsed.data;
}

/** 建立分享連結。密碼只存雜湊；開放欄位預設為空（敏感欄位全部隱藏）。 */
export async function createShareLink(
  db: Db,
  tripId: string,
  input: { label?: string; password: string; revealFields?: readonly string[] },
) {
  const problem = checkSharePassword(input.password);
  if (problem) throw new TripRuleError(problem);
  const label = cleanShareLabel(input.label);
  const revealFields = cleanRevealFields(input.revealFields);
  const passwordHash = await hashSharePassword(input.password);
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const [row] = await tx
      .insert(shareLinks)
      .values({ tripId, slug: newShareSlug(), label, passwordHash, revealFields })
      .returning({ id: shareLinks.id, slug: shareLinks.slug });
    return row;
  });
}

/** 修改分享連結的名稱、啟用狀態或開放欄位。重新啟用時一併解除暫停。 */
export async function updateShareLink(
  db: Db,
  tripId: string,
  linkId: string,
  input: { label?: string; enabled?: boolean; revealFields?: readonly string[] },
) {
  const changes: Partial<typeof shareLinks.$inferInsert> = {};
  if (input.label !== undefined) changes.label = cleanShareLabel(input.label);
  if (input.revealFields !== undefined) changes.revealFields = cleanRevealFields(input.revealFields);
  if (input.enabled !== undefined) {
    changes.enabled = input.enabled;
    if (input.enabled) Object.assign(changes, { failedAttempts: 0, lockedUntil: null });
  }
  await db.transaction(async (tx) => {
    await findShareLink(tx, tripId, linkId);
    if (Object.keys(changes).length) await tx.update(shareLinks).set(changes).where(eq(shareLinks.id, linkId));
  });
}

/** 刪除分享連結；已經用這個連結進來的訪客下一次請求就失效。 */
export async function removeShareLink(db: Db, tripId: string, linkId: string) {
  await db.transaction(async (tx) => {
    await findShareLink(tx, tripId, linkId);
    await tx.delete(shareLinks).where(eq(shareLinks.id, linkId));
  });
}

async function findShareLink(tx: Tx, tripId: string, linkId: string) {
  const [row] = await tx
    .select({ id: shareLinks.id })
    .from(shareLinks)
    .where(and(eq(shareLinks.id, linkId), eq(shareLinks.tripId, tripId)));
  if (!row) throw new TripRuleError("找不到這個分享連結");
  return row;
}

/** 建立或更新這趟行程對某地點的介紹卡。同一地點在同一趟行程只有一張卡。 */
export async function upsertTripPlace(
  db: Db,
  tripId: string,
  input: Omit<z.input<typeof tripPlaceInput>, "tripId">,
) {
  const data = parseOrThrow(tripPlaceInput.safeParse({ ...input, tripId }));
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const { tripId: _t, placeId: _p, ...changes } = data;
    void _t;
    void _p;
    const [row] = await tx
      .insert(tripPlaces)
      .values(data)
      .onConflictDoUpdate({ target: [tripPlaces.tripId, tripPlaces.placeId], set: changes })
      .returning();
    return row.id;
  });
}

/**
 * 補記時 AI 整理的景點卡欄位（#122）：只填這趟景點卡上還空著的欄位，不覆蓋已經寫好的內容。
 * 還沒有卡時建立一張（來源標為 AI）。回傳實際填入的欄位名稱。
 */
export async function fillTripPlace(
  db: Db,
  tripId: string,
  placeId: string,
  fields: { area?: string | null; blurb?: string | null; website?: string | null },
) {
  const wanted = Object.fromEntries(
    Object.entries(fields)
      .map(([key, value]) => [key, typeof value === "string" ? value.trim() : ""])
      .filter(([, value]) => value),
  ) as Partial<Record<"area" | "blurb" | "website", string>>;
  if (!Object.keys(wanted).length) return [];
  if (wanted.website && !/^https?:\/\//i.test(wanted.website)) throw new TripRuleError("官網網址要以 http:// 或 https:// 開頭");
  const data = { area: wanted.area?.slice(0, 40), blurb: wanted.blurb?.slice(0, 200), website: wanted.website?.slice(0, 500) };
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const [current] = await tx
      .select()
      .from(tripPlaces)
      .where(and(eq(tripPlaces.tripId, tripId), eq(tripPlaces.placeId, placeId)));
    if (!current) {
      await tx.insert(tripPlaces).values({ tripId, placeId, ...data, source: "ai" });
      return Object.keys(wanted);
    }
    const changes = Object.fromEntries(
      (Object.keys(wanted) as (keyof typeof wanted)[]).filter((key) => !current[key]).map((key) => [key, data[key]]),
    );
    if (Object.keys(changes).length) await tx.update(tripPlaces).set(changes).where(eq(tripPlaces.id, current.id));
    return Object.keys(changes);
  });
}

export async function addBooking(
  db: Db,
  tripId: string,
  input: Omit<z.input<typeof bookingInput>, "tripId">,
) {
  const data = parseOrThrow(bookingInput.safeParse({ ...input, tripId }));
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    if (data.segmentId) await segmentOf(tx, tripId, data.segmentId);
    const [row] = await tx.insert(bookings).values(data).returning();
    return row.id;
  });
}

export type BookingChanges = Partial<Omit<z.input<typeof bookingInput>, "tripId">>;

/** 修改訂位（未提供的欄位不改，值為 null 的清除）。訂位不在還原範圍內。 */
export async function updateBooking(db: Db, tripId: string, bookingId: string, changes: BookingChanges) {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.tripId, tripId)));
    if (!current) throw new TripRuleError("找不到這筆訂位");
    const merged: Record<string, unknown> = { ...current, ...changes, tripId };
    delete merged.id;
    delete merged.createdAt;
    const data = parseOrThrow(bookingInput.safeParse(Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null))));
    if (data.segmentId) await segmentOf(tx, tripId, data.segmentId);
    const nulls = Object.fromEntries(Object.entries(changes).filter(([, v]) => v === null).map(([k]) => [k, null]));
    await tx
      .update(bookings)
      .set({ ...data, ...nulls })
      .where(eq(bookings.id, bookingId));
  });
}

/** 刪除訂位；連到它的項目保留，只解除連結（項目由呼叫端決定是否一併移除）。 */
export async function removeBooking(db: Db, tripId: string, bookingId: string) {
  const deleted = await db
    .delete(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.tripId, tripId)))
    .returning({ id: bookings.id });
  if (deleted.length === 0) throw new TripRuleError("找不到這筆訂位");
}

// ---------- 成員 ----------
//
// 成員變動不列入還原。誰可以管理成員由權限模組判斷（trip.manageMembers）。

/** 以信箱把已登入過的使用者加為同行編輯者。 */
export async function addEditor(db: Db, tripId: string, email: string) {
  const normalized = email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, normalized));
    if (!user) {
      throw new TripRuleError("這個信箱還沒有登入過 TripWorld，請對方先登入一次（需在邀請名單內）");
    }
    const [existing] = await tx
      .select()
      .from(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, user.id)));
    if (existing) throw new TripRuleError("對方已經是這趟行程的成員");
    await tx.insert(tripMembers).values({ tripId, userId: user.id, role: "editor" });
    return user.id;
  });
}

/**
 * 一次性邀請連結登入後，把本人加為同行編輯者。已經是成員（含擁有者）時不變更。
 * 誰可以產生這種連結由權限模組判斷（只有行程擁有者兼管理者）。
 */
export async function joinTripAsEditor(db: Db, tripId: string, userId: string) {
  await db
    .insert(tripMembers)
    .values({ tripId, userId, role: "editor" })
    .onConflictDoNothing({ target: [tripMembers.tripId, tripMembers.userId] });
}

/** 移除同行編輯者。擁有者不能移除。 */
export async function removeEditor(db: Db, tripId: string, userId: string) {
  await db.transaction(async (tx) => {
    const [member] = await tx
      .select()
      .from(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)));
    if (!member) throw new TripRuleError("找不到這位成員");
    if (member.role === "owner") throw new TripRuleError("擁有者不能移除");
    await tx.delete(tripMembers).where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)));
  });
}

// ---------- 刪除行程 ----------

/**
 * 刪除整趟行程與其所有附屬資料（城市段、每日、項目、提案、修改紀錄等，由資料表的串聯刪除處理）。
 * 刪除後無法還原。誰可以刪除由權限模組判斷（trip.delete，只有擁有者）。
 * 地點與願望清單條目屬於使用者，不跟著刪除；條目若因此不再排在任何一天，狀態回到「想去」。
 */
export async function deleteTrip(db: Db, tripId: string) {
  await db.transaction(async (tx) => {
    await assertTripExists(tx, tripId);
    const linkedWishes = await tx
      .select({ wishItemId: items.wishItemId })
      .from(items)
      .where(and(eq(items.tripId, tripId), sql`${items.wishItemId} is not null`));
    await tx.delete(trips).where(eq(trips.id, tripId));
    await syncWishStatuses(tx, tripId, linkedWishes);
  });
}

// ---------- 還原 ----------

/**
 * 還原最近一次修改，回到修改前的樣子。可連續呼叫逐步往回。
 * 回傳被還原的動作；沒有可還原的修改時回傳 null。
 *
 * 已知限制：還原會把被刪除的城市段與項目建回來，但訂位與照片對它們的
 * 連結在刪除當下已經解除，不會自動接回。
 */
export async function undoLast(db: Db, tripId: string): Promise<Action | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from ${trips} where ${trips.id} = ${tripId} for update`);
    const [last] = await tx
      .select()
      .from(changeLogs)
      .where(and(eq(changeLogs.tripId, tripId), eq(changeLogs.entity, "trip")))
      .orderBy(desc(changeLogs.at), desc(changeLogs.id))
      .limit(1);
    if (!last || last.before === null) return null;

    const beforeUndo = await takeSnapshot(tx, tripId);
    await restoreSnapshot(tx, tripId, reviveSnapshot(last.before as Snapshot));
    await assertInvariants(tx, tripId);
    await syncWishStatuses(tx, tripId, beforeUndo.items);
    await tx.delete(changeLogs).where(eq(changeLogs.id, last.id));
    return last.after as Action;
  });
}

/**
 * 整批還原某個提案帶來的修改。只有在提案之後沒有其他修改時才能還原，
 * 以免把別人後來的修改一起倒回去。回傳還原的步數。
 */
export async function undoProposal(db: Db, tripId: string, proposalId: string) {
  const recent = await db
    .select({ proposalId: changeLogs.proposalId, before: changeLogs.before })
    .from(changeLogs)
    .where(eq(changeLogs.tripId, tripId))
    .orderBy(desc(changeLogs.at), desc(changeLogs.id));
  const steps = recent.findIndex((entry) => entry.proposalId !== proposalId);
  const count = steps === -1 ? recent.length : steps;
  if (count === 0) throw new TripRuleError("提案採用後已有其他修改，無法整批還原；可逐步還原");
  if (recent.slice(0, count).some((entry) => entry.before === null)) {
    throw new TripRuleError("這個提案的修改已超過可還原的步數");
  }
  // 若有更早的同一提案紀錄被其他修改隔開，表示提案之後還有別的修改。
  if (recent.slice(count).some((entry) => entry.proposalId === proposalId)) {
    throw new TripRuleError("提案採用後已有其他修改，無法整批還原；可逐步還原");
  }
  for (let i = 0; i < count; i++) await undoLast(db, tripId);
  return count;
}

// 快照存成 JSON 後，時間會變成字串，還原前轉回來。
function reviveSnapshot(raw: Snapshot): Snapshot {
  const date = (value: Date | string) => new Date(value);
  return {
    ...raw,
    trip: { ...raw.trip, createdAt: date(raw.trip.createdAt), updatedAt: date(raw.trip.updatedAt) },
    items: raw.items.map((item) => ({ ...item, updatedAt: date(item.updatedAt) })),
  };
}

async function restoreSnapshot(tx: Tx, tripId: string, snapshot: Snapshot) {
  const ids = <T extends { id: string }>(rows: T[]) => rows.map((r) => r.id);
  const current = await takeSnapshot(tx, tripId);

  // 1. 刪掉快照裡沒有的資料，由內而外。
  const extra = <T extends { id: string }>(now: T[], then: T[]) => {
    const kept = new Set(ids(then));
    return ids(now).filter((id) => !kept.has(id));
  };
  const extraItems = extra(current.items, snapshot.items);
  // 旅途記錄不在快照內：還原若要刪掉已有記錄的項目（例如補記的計畫外項目），整筆擋下。
  const recorded = await recordedItemIds(tx, extraItems);
  if (recorded.size) {
    const titles = current.items.filter((i) => recorded.has(i.id)).map((i) => `「${i.title}」`);
    throw new TripRuleError(`還原會刪掉已有旅途記錄的項目${titles.join("、")}，無法還原`);
  }
  if (extraItems.length) await tx.delete(items).where(inArray(items.id, extraItems));
  const extraVariants = extra(current.variants, snapshot.variants);
  if (extraVariants.length) await tx.delete(dayVariants).where(inArray(dayVariants.id, extraVariants));
  const extraDays = extra(current.days, snapshot.days);
  if (extraDays.length) await tx.delete(tripDays).where(inArray(tripDays.id, extraDays));
  const extraSegments = extra(current.segments, snapshot.segments);
  if (extraSegments.length) await tx.delete(tripSegments).where(inArray(tripSegments.id, extraSegments));

  // 2. 留下來的資料先挪開會互相衝突的欄位（段內序號、主版本），再寫回快照的值。
  const remainingDays = ids(current.days).filter((id) => !extraDays.includes(id));
  if (remainingDays.length) {
    await tx
      .update(tripDays)
      .set({ dayIndex: sql`${tripDays.dayIndex} + 100000` })
      .where(inArray(tripDays.id, remainingDays));
  }
  const remainingVariants = ids(current.variants).filter((id) => !extraVariants.includes(id));
  if (remainingVariants.length) {
    await tx.update(dayVariants).set({ isPrimary: false }).where(inArray(dayVariants.id, remainingVariants));
  }

  // 3. 由外而內寫回。
  const { id: _tripId, ...tripFields } = snapshot.trip;
  void _tripId;
  await tx.update(trips).set(tripFields).where(eq(trips.id, tripId));
  for (const row of snapshot.segments) {
    await tx.insert(tripSegments).values(row).onConflictDoUpdate({ target: tripSegments.id, set: row });
  }
  for (const row of snapshot.days) {
    await tx.insert(tripDays).values(row).onConflictDoUpdate({ target: tripDays.id, set: row });
  }
  // 主版本最後寫，避免同一天暫時出現兩個主版本。
  const byPrimary = [...snapshot.variants].sort((a, b) => Number(a.isPrimary) - Number(b.isPrimary));
  for (const row of byPrimary) {
    await tx.insert(dayVariants).values(row).onConflictDoUpdate({ target: dayVariants.id, set: row });
  }
  for (const row of snapshot.items) {
    await tx.insert(items).values(row).onConflictDoUpdate({ target: items.id, set: row });
  }
}

// ---------- 讀取 ----------

/** 整趟行程的巢狀結構，每天附上推算出的日期。 */
export async function getTripView(db: Db, tripId: string) {
  return db.transaction(async (tx) => {
    const snapshot = await takeSnapshot(tx, tripId);
    const byOrder = <T extends { order: number; id: string }>(a: T, b: T) =>
      a.order - b.order || a.id.localeCompare(b.id);

    let nightsBefore = 0;
    const segments = snapshot.segments.map((segment) => {
      const days = snapshot.days
        .filter((d) => d.segmentId === segment.id)
        .sort((a, b) => a.dayIndex - b.dayIndex)
        .map((day) => ({
          ...day,
          date: dateOfDay(snapshot.trip.startDate, nightsBefore, day.dayIndex),
          variants: snapshot.variants
            .filter((v) => v.dayId === day.id)
            .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.id.localeCompare(b.id))
            .map((variant) => ({
              ...variant,
              items: snapshot.items.filter((i) => i.variantId === variant.id).sort(byOrder),
            })),
        }));
      nightsBefore += segment.nights;
      return { ...segment, days };
    });

    return {
      trip: snapshot.trip,
      segments,
      unscheduled: snapshot.items.filter((i) => i.variantId === null).sort(byOrder),
    };
  });
}

export type TripView = Awaited<ReturnType<typeof getTripView>>;

// ---------- 備份還原（里程碑三 T31） ----------

/** JSON 裡的時刻是字串，依資料表定義換回 Date（日期欄位維持字串）。 */
function revive<T extends PgTable>(table: T, rows: readonly Record<string, unknown>[]) {
  const timestampKeys = Object.entries(getTableColumns(table))
    .filter(([, column]) => column.dataType === "date")
    .map(([key]) => key);
  return rows.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const key of timestampKeys) if (typeof copy[key] === "string") copy[key] = new Date(copy[key] as string);
    return copy as T["$inferInsert"];
  });
}

type BackupRows = Record<string, unknown>[];
export type TripBackupInput = {
  format: string;
  version: number;
  trip: Record<string, unknown> & { id: string; title: string };
  members: { userId: string; role: "owner" | "editor"; name: string; email: string }[];
  places: (Record<string, unknown> & { id: string; provider?: string | null; providerPlaceId?: string | null })[];
  segments: BackupRows;
  days: BackupRows;
  variants: BackupRows;
  transitLines: BackupRows;
  tipSections: BackupRows;
  bookings: BackupRows;
  items: BackupRows;
  itemRecords: BackupRows;
  tripPlaces: BackupRows;
  photos: BackupRows;
};

/**
 * 把匯出的備份（src/trip/backup.ts）寫回資料庫，保留原本的識別碼。用於服務中斷後的還原與
 * 「匯出檔可重新匯入」的驗收（scripts/import-trip.ts）。
 * - 行程已存在時拒絕，不覆蓋。
 * - 成員依信箱對應既有帳號；沒有的建立帳號（之後仍要在邀請名單內才能登入）。
 * - 地點依識別碼或地圖服務的識別碼對應既有地點；沒有的建立（不含座標）。
 */
export async function restoreTripBackup(db: Db, backup: TripBackupInput) {
  if (!backup || typeof backup !== "object" || backup.format !== "tripworld-trip-backup" || backup.version !== 1) throw new TripRuleError("不是這個系統的行程備份，或版本不支援");
  return db.transaction(async (tx) => {
    const [exists] = await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, backup.trip.id));
    if (exists) throw new TripRuleError(`這趟行程已存在（${backup.trip.title}），不覆蓋`);

    const userMap = new Map<string, string>();
    for (const member of backup.members) {
      const [byEmail] = await tx.select({ id: users.id }).from(users).where(eq(users.email, member.email));
      if (byEmail) userMap.set(member.userId, byEmail.id);
      else {
        await tx.insert(users).values({ id: member.userId, name: member.name, email: member.email });
        userMap.set(member.userId, member.userId);
      }
    }
    // 不在成員名單的人（已離開的成員）留下的記錄，記錄者改為空。
    const user = (id: unknown) => (typeof id === "string" ? (userMap.get(id) ?? null) : null);

    const placeMap = new Map<string, string>();
    for (const place of backup.places) {
      const [byId] = await tx.select({ id: places.id }).from(places).where(eq(places.id, place.id));
      if (byId) {
        placeMap.set(place.id, byId.id);
        continue;
      }
      if (place.provider && place.providerPlaceId) {
        const [same] = await tx
          .select({ id: places.id })
          .from(places)
          .where(and(eq(places.provider, place.provider), eq(places.providerPlaceId, place.providerPlaceId)));
        if (same) {
          placeMap.set(place.id, same.id);
          continue;
        }
      }
      await tx.insert(places).values(revive(places, [{ ...place, geoLat: null, geoLng: null, geoFetchedAt: null }]));
      placeMap.set(place.id, place.id);
    }
    const place = (id: unknown) => (typeof id === "string" ? (placeMap.get(id) ?? id) : null);
    const placeField = (rows: BackupRows, ...keys: string[]) =>
      rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, keys.includes(k) ? place(v) : v])));

    await tx.insert(trips).values(revive(trips, [backup.trip]));
    await tx.insert(tripMembers).values(backup.members.map((m) => ({ tripId: backup.trip.id, userId: userMap.get(m.userId)!, role: m.role })));
    const insert = async <T extends PgTable>(table: T, rows: BackupRows) => {
      if (rows.length) await tx.insert(table).values(revive(table, rows));
    };
    await insert(tripSegments, placeField(backup.segments, "cityPlaceId"));
    await insert(tripDays, backup.days);
    await insert(dayVariants, backup.variants);
    await insert(transitLines, backup.transitLines);
    await insert(tipSections, backup.tipSections);
    await insert(bookings, placeField(backup.bookings, "departAirportPlaceId", "arriveAirportPlaceId", "placeId"));
    await insert(
      items,
      placeField(backup.items, "placeId").map((item) => ({
        ...item,
        wishItemId: null,
        updatedBy: user(item.updatedBy),
        choicePlaceIds: Array.isArray(item.choicePlaceIds) ? item.choicePlaceIds.map((id) => place(id)) : item.choicePlaceIds,
      })),
    );
    await insert(itemRecords, placeField(backup.itemRecords, "chosenPlaceId").map((r) => ({ ...r, recordedBy: user(r.recordedBy) })));
    await insert(tripPlaces, placeField(backup.tripPlaces, "placeId"));
    await insert(photos, backup.photos.map((p) => ({ ...p, uploaderId: user(p.uploaderId) })));
    return backup.trip.id;
  });
}
