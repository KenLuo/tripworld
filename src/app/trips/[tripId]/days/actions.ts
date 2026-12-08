"use server";

import { getDb } from "@/db/client";
import type { Arrival, ItemTime } from "@/db/json-types";
import {
  addItem,
  addVariant,
  moveItem,
  removeItem,
  removeVariant,
  setPrimaryVariant,
  updateItem,
  updateVariant,
} from "@/trip/core";

import { placesProviderFromEnv } from "@/places/provider";
import { resolvePlace } from "@/places/service";

import { authorize, run } from "../../action-utils";

/** 依項目類型推測地點類型（只影響地點分類，不影響項目）。 */
const PLACE_KIND = {
  meal: "restaurant",
  shopping: "shop",
  lodging: "hotel",
  flight: "airport",
  transit: "station",
  activity: "activity",
} as const;

/**
 * 把使用者輸入的地點（名稱或 Google 地圖連結）交給地點服務，回傳地點識別碼與提示。
 * 回傳 undefined 表示不更動地點；null 表示清除地點。
 */
async function placeFor(
  tripId: string,
  userId: string,
  kind: ItemFields["kind"],
  input: string | null | undefined,
): Promise<{ placeId: string | null | undefined; notice?: string }> {
  if (input === undefined) return { placeId: undefined };
  if (input === null || !input.trim()) return { placeId: null };
  const result = await resolvePlace(
    getDb(),
    { provider: placesProviderFromEnv() },
    {
      input,
      kind: PLACE_KIND[kind as keyof typeof PLACE_KIND] ?? "sight",
      tripId,
      userId,
    },
  );
  return { placeId: result.placeId, notice: result.notice };
}

// 每日畫面的寫入動作：一律先經權限模組（trip.edit），再經行程核心邏輯。

export type ItemFields = {
  kind: "flight" | "lodging" | "meal" | "sight" | "shopping" | "transit" | "activity" | "free" | "note";
  title: string;
  description?: string | null;
  time?: ItemTime | null;
  isKey?: boolean;
  arrival?: Arrival | null;
  /** 地點：名稱或 Google 地圖連結。未提供表示不更動，空字串表示清除。 */
  place?: string | null;
};

/** 畫面送來的欄位只取允許修改的部分，其餘（地點、訂位、來源）不接受。 */
function pick(fields: Partial<ItemFields>) {
  const result: Partial<ItemFields> = {};
  if (fields.kind !== undefined) result.kind = fields.kind;
  if (fields.title !== undefined) result.title = fields.title;
  if (fields.description !== undefined) result.description = fields.description?.trim() || null;
  if (fields.time !== undefined) result.time = fields.time;
  if (fields.isKey !== undefined) result.isKey = fields.isKey;
  if (fields.arrival !== undefined) result.arrival = fields.arrival;
  return result;
}

const nullsToUndefined = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(Object.entries(value).map(([k, v]) => [k, v ?? undefined])) as {
    [K in keyof T]: Exclude<T[K], null>;
  };

export async function addItemAction(tripId: string, variantId: string | null, fields: ItemFields) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    const data = nullsToUndefined(pick(fields));
    const place = await placeFor(tripId, actor.userId, fields.kind, fields.place);
    await addItem(getDb(), tripId, actor.userId, {
      ...data,
      kind: fields.kind,
      title: fields.title,
      placeId: place.placeId ?? undefined,
      variantId: variantId ?? undefined,
      source: "user",
    });
    return place.notice;
  });
}

export async function updateItemAction(tripId: string, itemId: string, fields: Partial<ItemFields>) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    const place = await placeFor(tripId, actor.userId, fields.kind ?? "sight", fields.place);
    await updateItem(getDb(), tripId, actor.userId, itemId, {
      ...pick(fields),
      ...(place.placeId !== undefined ? { placeId: place.placeId } : {}),
    });
    return place.notice;
  });
}

export async function removeItemAction(tripId: string, itemId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await removeItem(getDb(), tripId, actor.userId, itemId);
  });
}

/**
 * 搬移項目到某個版本的指定位置；variantId 為 null 代表移到未排入。
 * 拖到另一個時段時一併傳入新的時間（null 為未定時段），同一步完成。
 */
export async function moveItemAction(tripId: string, itemId: string, variantId: string | null, toIndex?: number, time?: ItemTime | null) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await moveItem(getDb(), tripId, actor.userId, itemId, variantId, toIndex, time === undefined ? {} : { time });
  });
}

export async function addVariantAction(
  tripId: string,
  dayId: string,
  input: { label: string; condition?: string; summary?: string },
) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await addVariant(getDb(), tripId, actor.userId, dayId, {
      label: input.label.trim(),
      condition: input.condition?.trim() || undefined,
      summary: input.summary?.trim() || undefined,
    });
  });
}

export async function updateVariantAction(
  tripId: string,
  variantId: string,
  changes: { title?: string | null; summary?: string | null },
) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await updateVariant(getDb(), tripId, actor.userId, variantId, {
      ...(changes.title !== undefined ? { title: changes.title?.trim() || null } : {}),
      ...(changes.summary !== undefined ? { summary: changes.summary?.trim() || null } : {}),
    });
  });
}

export async function setPrimaryVariantAction(tripId: string, variantId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await setPrimaryVariant(getDb(), tripId, actor.userId, variantId);
  });
}

export async function removeVariantAction(tripId: string, variantId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await removeVariant(getDb(), tripId, actor.userId, variantId);
  });
}
