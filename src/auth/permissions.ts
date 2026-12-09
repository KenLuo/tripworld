import { and, eq } from "drizzle-orm";

import type { Db } from "@/db/client";
import type { SensitiveField } from "@/db/json-types";
import { itemRecords, photos, tripMembers, trips, wishItems } from "@/db/schema";

// 權限判斷的唯一入口：誰能讀寫什麼只在這裡決定，其他程式一律呼叫這裡，不自行比對角色。
//
// 角色（docs/product-spec.md 4.9）：
// - 擁有者：建立行程、使用 AI、管理成員與分享設定，以及編輯者能做的一切。
// - 同行編輯者：檢視與修改行程、打卡、上傳照片與短文；看得到訂位代號等敏感欄位。
// - 訪客：憑分享連結唯讀，敏感欄位只看得到擁有者開放的項目。
// - 非成員：什麼都不能做。管理者身分不會讓人看到別人的行程。

export class PermissionError extends Error {
  constructor(message = "沒有權限進行這個操作") {
    super(message);
    this.name = "PermissionError";
  }
}

/** 發出請求的人。訪客只在分享連結的密碼驗證通過後才會成立。 */
export type Actor =
  | { kind: "user"; userId: string; isAdmin: boolean }
  | { kind: "guest"; tripId: string; revealFields: readonly SensitiveField[] }
  | { kind: "anonymous" };

export const tripActions = [
  "trip.view",
  "trip.edit",
  "trip.viewSensitive",
  "trip.useAi",
  "trip.record",
  "trip.manageMembers",
  "trip.manageShare",
  "trip.delete",
  // 出發前檢查（T31）：匯出整趟備份（含訂位代號等全部欄位）、重新取得座標。
  "trip.export",
] as const;
export type TripAction = (typeof tripActions)[number];

export type TripAccessRole = "owner" | "editor" | "guest";

const ROLE_ACTIONS: Record<TripAccessRole, ReadonlySet<TripAction>> = {
  owner: new Set(tripActions),
  editor: new Set(["trip.view", "trip.edit", "trip.viewSensitive", "trip.record"]),
  guest: new Set(["trip.view"]),
};

const ACTION_MESSAGES: Record<TripAction, string> = {
  "trip.view": "沒有權限檢視這趟行程",
  "trip.edit": "沒有權限修改這趟行程",
  "trip.viewSensitive": "沒有權限檢視訂位與費用資料",
  "trip.useAi": "只有行程擁有者可以使用 AI",
  "trip.record": "只有同行成員可以記錄旅途",
  "trip.manageMembers": "只有行程擁有者可以管理成員",
  "trip.manageShare": "只有行程擁有者可以管理分享設定",
  "trip.delete": "只有行程擁有者可以刪除行程",
  "trip.export": "只有行程擁有者可以匯出備份與做出發前檢查",
};

export type TripAccess = {
  role: TripAccessRole | null;
  can: (action: TripAction) => boolean;
  /** 分享時預設隱藏的欄位，此人看不看得到。 */
  canSee: (field: SensitiveField) => boolean;
};

/** 查出某人對某趟行程的角色與可做的事。 */
export async function getTripAccess(db: Db, actor: Actor, tripId: string): Promise<TripAccess> {
  let role: TripAccessRole | null = null;
  if (actor.kind === "user") {
    const [member] = await db
      .select({ role: tripMembers.role })
      .from(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, actor.userId)));
    role = member?.role ?? null;
  } else if (actor.kind === "guest" && actor.tripId === tripId) {
    role = "guest";
  }
  const actions = role ? ROLE_ACTIONS[role] : new Set<TripAction>();
  return {
    role,
    can: (action) => actions.has(action),
    canSee: (field) => {
      if (actions.has("trip.viewSensitive")) return true;
      return role === "guest" && actor.kind === "guest" && actor.revealFields.includes(field);
    },
  };
}

/** 某個角色能不能做某件事；給已查出角色的列表畫面用（例如行程列表的刪除按鈕）。 */
export function roleCan(role: TripAccessRole | null, action: TripAction) {
  return role ? ROLE_ACTIONS[role].has(action) : false;
}

export async function canOnTrip(db: Db, actor: Actor, tripId: string, action: TripAction) {
  return (await getTripAccess(db, actor, tripId)).can(action);
}

/** 不符合就丟出 PermissionError。行程不存在時與沒有權限的訊息相同，不透露行程是否存在。 */
export async function assertCanOnTrip(db: Db, actor: Actor, tripId: string, action: TripAction) {
  if (!(await canOnTrip(db, actor, tripId, action))) {
    throw new PermissionError(ACTION_MESSAGES[action]);
  }
}

/**
 * 旅途記錄的修改與刪除：本人才能修改自己的記錄；刪除則本人或行程擁有者都可以
 * （擁有者整理記錄用）。都必須仍是可以記錄的成員。記錄不存在時與沒有權限的訊息相同。
 */
export async function assertCanChangeRecord(
  db: Db,
  actor: Actor,
  tripId: string,
  recordId: string,
  change: "edit" | "delete",
) {
  const access = await getTripAccess(db, actor, tripId);
  const [row] = await db
    .select({ recordedBy: itemRecords.recordedBy })
    .from(itemRecords)
    .where(and(eq(itemRecords.id, recordId), eq(itemRecords.tripId, tripId)));
  const own = actor.kind === "user" && row?.recordedBy === actor.userId;
  const allowed =
    access.can("trip.record") && !!row && (own || (change === "delete" && access.role === "owner"));
  if (!allowed) throw new PermissionError(change === "edit" ? "只能修改自己的記錄" : "只能刪除自己的記錄");
}

/** 刪除照片（里程碑三 T27）：上傳的本人或行程擁有者，且仍是可以記錄的成員。 */
export async function assertCanRemovePhoto(db: Db, actor: Actor, tripId: string, photoId: string) {
  const access = await getTripAccess(db, actor, tripId);
  const [row] = await db
    .select({ uploaderId: photos.uploaderId })
    .from(photos)
    .where(and(eq(photos.id, photoId), eq(photos.tripId, tripId)));
  const own = actor.kind === "user" && row?.uploaderId === actor.userId;
  if (!(access.can("trip.record") && !!row && (own || access.role === "owner"))) {
    throw new PermissionError("只能刪除自己的照片");
  }
}

/** 登入的使用者（都在邀請名單內）可以建立行程，建立者成為擁有者。 */
export function assertCanCreateTrip(actor: Actor): asserts actor is Extract<Actor, { kind: "user" }> {
  if (actor.kind !== "user") throw new PermissionError("請先登入");
}

/** 管理邀請名單、用量紀錄與額度。 */
export function assertAdmin(actor: Actor): asserts actor is Extract<Actor, { kind: "user" }> {
  if (actor.kind !== "user" || !actor.isAdmin) throw new PermissionError("只有管理者可以進行這個操作");
}

/**
 * 畫面上的回饋（docs/feedback-pipeline.md）：回饋會成為 AI 開發的工作指示，第一版只給系統擁有者，
 * 也就是管理者。行程的「擁有者」角色不算：家人自己建立行程也會成為那趟的擁有者。
 */
export function assertCanSendFeedback(actor: Actor): asserts actor is Extract<Actor, { kind: "user" }> {
  if (actor.kind !== "user" || !actor.isAdmin) throw new PermissionError("目前只有系統擁有者可以送出回饋");
}

/** 願望清單屬於個人：只有本人可以檢視與修改。 */
export async function assertCanOnWishItem(db: Db, actor: Actor, wishItemId: string) {
  if (actor.kind !== "user") throw new PermissionError("請先登入");
  const [row] = await db
    .select({ userId: wishItems.userId })
    .from(wishItems)
    .where(eq(wishItems.id, wishItemId));
  if (!row || row.userId !== actor.userId) throw new PermissionError("沒有權限使用這個願望清單條目");
}

/** 列出某人可以檢視的行程識別碼（行程列表用）。 */
export async function listViewableTripIds(db: Db, actor: Actor) {
  if (actor.kind === "guest") return [actor.tripId];
  if (actor.kind !== "user") return [];
  const rows = await db
    .select({ id: trips.id })
    .from(trips)
    .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
    .where(eq(tripMembers.userId, actor.userId));
  return rows.map((r) => r.id);
}
