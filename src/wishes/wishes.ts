import { and, desc, eq, inArray } from "drizzle-orm";

import { type Actor, assertCanOnWishItem, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, wishItems } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { addItem, TripRuleError } from "@/trip/core";

// 願望清單（T10）：個人的想去清單。輸入一句話或地圖連結，經地點服務整理成條目。
// 權限：只有本人可以檢視與修改（權限模組 assertCanOnWishItem）。

type PlaceKind = (typeof places.$inferInsert)["kind"];

function requireUser(actor: Actor) {
  if (actor.kind !== "user") throw new PermissionError("請先登入");
  return actor;
}

export function normalizeTags(tags: readonly string[]) {
  return [...new Set(tags.map((t) => t.trim().replace(/^#/, "")).filter(Boolean))].slice(0, 12);
}

/** 從一句話裡取出要查詢的地點：連結照用；文字取第一行，去掉「想去」之類的開頭。 */
export function placeQueryFrom(input: string) {
  const text = input.trim();
  if (/^https?:\/\//.test(text)) return text;
  return text
    .split(/\n/)[0]
    .replace(/^(想去|好想去|一定要去|必去|去|看|吃)\s*/, "")
    .slice(0, 80);
}

export async function addWish(
  db: Db,
  provider: PlacesProvider | null,
  actor: Actor,
  input: { text: string; place?: string; note?: string; tags?: string[]; kind?: PlaceKind },
) {
  const user = requireUser(actor);
  const text = input.text.trim();
  if (!text) throw new TripRuleError("請輸入想去的地方");
  const query = input.place?.trim() || placeQueryFrom(text);
  const place = await resolvePlace(
    db,
    { provider },
    { input: query, name: /^https?:\/\//.test(query) ? undefined : query, kind: input.kind ?? "sight", tripId: null, userId: user.userId },
  );
  const [row] = await db
    .insert(wishItems)
    .values({
      userId: user.userId,
      placeId: place.placeId,
      rawInput: text,
      note: input.note?.trim() || null,
      tags: normalizeTags(input.tags ?? []),
    })
    .returning({ id: wishItems.id });
  return { id: row.id, notice: place.notice };
}

export async function updateWish(
  db: Db,
  actor: Actor,
  wishId: string,
  changes: { note?: string | null; tags?: string[]; status?: "open" | "done" },
) {
  await assertCanOnWishItem(db, actor, wishId);
  const set: Partial<typeof wishItems.$inferInsert> = {};
  if (changes.note !== undefined) set.note = changes.note?.trim() || null;
  if (changes.tags !== undefined) set.tags = normalizeTags(changes.tags);
  if (changes.status !== undefined) set.status = changes.status;
  if (Object.keys(set).length) await db.update(wishItems).set(set).where(eq(wishItems.id, wishId));
}

export async function removeWish(db: Db, actor: Actor, wishId: string) {
  await assertCanOnWishItem(db, actor, wishId);
  await db.delete(wishItems).where(eq(wishItems.id, wishId));
}

/** 自己的願望清單，新的在前，附上地點資訊。 */
export async function listWishes(db: Db, actor: Actor) {
  const user = requireUser(actor);
  return db
    .select({
      id: wishItems.id,
      rawInput: wishItems.rawInput,
      note: wishItems.note,
      tags: wishItems.tags,
      status: wishItems.status,
      createdAt: wishItems.createdAt,
      place: {
        id: places.id,
        name: places.name,
        kind: places.kind,
        verification: places.verification,
        providerPlaceId: places.providerPlaceId,
      },
    })
    .from(wishItems)
    .leftJoin(places, eq(places.id, wishItems.placeId))
    .where(eq(wishItems.userId, user.userId))
    .orderBy(desc(wishItems.createdAt), desc(wishItems.id));
}

export type WishRow = Awaited<ReturnType<typeof listWishes>>[number];

const ITEM_KIND_FOR_PLACE: Partial<Record<PlaceKind, "meal" | "shopping" | "activity" | "sight">> = {
  restaurant: "meal",
  cafe: "meal",
  market: "shopping",
  shop: "shopping",
  activity: "activity",
};

/**
 * 把願望條目放進行程的「未排入」，每個條目一個項目並記下來源條目。
 * 呼叫端須先確認操作者可以修改這趟行程；條目則在這裡確認是本人的。
 */
export async function addWishesToTrip(db: Db, actor: Actor, tripId: string, wishIds: readonly string[]) {
  const user = requireUser(actor);
  const unique = [...new Set(wishIds)];
  if (unique.length === 0) return 0;
  const rows = await db
    .select({ wish: wishItems, place: places })
    .from(wishItems)
    .leftJoin(places, eq(places.id, wishItems.placeId))
    .where(and(inArray(wishItems.id, unique), eq(wishItems.userId, user.userId)));
  if (rows.length !== unique.length) throw new PermissionError("沒有權限使用這個願望清單條目");
  for (const { wish, place } of rows) {
    await addItem(db, tripId, user.userId, {
      kind: (place && ITEM_KIND_FOR_PLACE[place.kind]) ?? "sight",
      title: place?.name ?? wish.rawInput.slice(0, 80),
      description: wish.note ?? (place && place.name !== wish.rawInput ? wish.rawInput : undefined),
      placeId: place?.id,
      wishItemId: wish.id,
      source: "user",
    });
  }
  return rows.length;
}
