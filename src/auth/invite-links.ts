import { createHash, randomBytes } from "node:crypto";

import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";

import type { Db } from "@/db/client";
import { inviteLinks, invites, trips } from "@/db/schema";
import { joinTripAsEditor } from "@/trip/core";

import { normalizeEmail } from "./invites";
import { type Actor, assertAdmin, assertCanOnTrip } from "./permissions";

// 一次性邀請連結：管理者產生後交給家人，對方點開、以 Google 登入，信箱就自動加入邀請名單；
// 產生時指定了行程的，同時成為該行程的同行編輯者。
// - 連結內的代碼只出現一次（產生當下），資料庫只存雜湊。
// - 用過一次或超過期限就失效；尚未使用的可以由管理者撤銷。
// - 代碼在登入流程中由伺服器帶過 Google 的往返（Better Auth 的 OAuth 狀態），不放在瀏覽器可改的地方。

export const INVITE_LINK_DAYS = 7;
export const MAX_LABEL = 40;

const TOKEN = /^[A-Za-z0-9_-]{24,64}$/;

export class InviteLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InviteLinkError";
  }
}

export function hashInviteToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isInviteTokenFormat(token: unknown): token is string {
  return typeof token === "string" && TOKEN.test(token);
}

/** 產生連結。指定行程時，管理者必須是該行程的擁有者（能管理成員）。回傳的代碼只在這時拿得到。 */
export async function createInviteLink(
  db: Db,
  actor: Actor,
  input: { label?: string; tripId?: string | null },
  now = new Date(),
) {
  assertAdmin(actor);
  const label = input.label?.trim() || null;
  if (label && label.length > MAX_LABEL) throw new InviteLinkError(`備註最多 ${MAX_LABEL} 個字`);
  const tripId = input.tripId || null;
  if (tripId && !z.uuid().safeParse(tripId).success) throw new InviteLinkError("找不到這趟行程");
  if (tripId) await assertCanOnTrip(db, actor, tripId, "trip.manageMembers");
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(now.getTime() + INVITE_LINK_DAYS * 24 * 60 * 60 * 1000);
  const [row] = await db
    .insert(inviteLinks)
    .values({ tokenHash: hashInviteToken(token), label, tripId, createdBy: actor.userId, expiresAt })
    .returning({ id: inviteLinks.id });
  return { id: row.id, token, expiresAt };
}

export type InviteLinkSummary = {
  id: string;
  label: string | null;
  tripTitle: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  usedEmail: string | null;
  expired: boolean;
};

/** 管理頁用：最近產生的連結（含已使用、已逾期）。 */
export async function listInviteLinks(db: Db, actor: Actor, now = new Date()): Promise<InviteLinkSummary[]> {
  assertAdmin(actor);
  const rows = await db
    .select({
      id: inviteLinks.id,
      label: inviteLinks.label,
      tripTitle: trips.title,
      expiresAt: inviteLinks.expiresAt,
      usedAt: inviteLinks.usedAt,
      usedEmail: inviteLinks.usedEmail,
    })
    .from(inviteLinks)
    .leftJoin(trips, eq(trips.id, inviteLinks.tripId))
    .orderBy(desc(inviteLinks.createdAt))
    .limit(30);
  return rows.map((row) => ({ ...row, expired: !row.usedAt && row.expiresAt <= now }));
}

/** 撤銷尚未使用的連結。已使用的保留作紀錄。 */
export async function revokeInviteLink(db: Db, actor: Actor, id: string) {
  assertAdmin(actor);
  if (!z.uuid().safeParse(id).success) return;
  await db.delete(inviteLinks).where(and(eq(inviteLinks.id, id), isNull(inviteLinks.usedAt)));
}

const usable = (token: string, now: Date) =>
  and(eq(inviteLinks.tokenHash, hashInviteToken(token)), isNull(inviteLinks.usedAt), gt(inviteLinks.expiresAt, now));

/** 連結是否還能用；可用時回傳要加入的行程名稱（給邀請頁顯示）。 */
export async function findUsableInviteLink(db: Db, token: unknown, now = new Date()) {
  if (!isInviteTokenFormat(token)) return null;
  const [row] = await db
    .select({ tripId: inviteLinks.tripId, tripTitle: trips.title })
    .from(inviteLinks)
    .leftJoin(trips, eq(trips.id, inviteLinks.tripId))
    .where(usable(token, now));
  return row ?? null;
}

/**
 * 登入成功、建立工作階段前使用連結：標示已使用（同一時間只有一個人用得到），
 * 信箱加入邀請名單，有指定行程時加為同行編輯者。連結已失效時回傳 null。
 */
export async function redeemInviteLink(
  db: Db,
  token: unknown,
  user: { id: string; email: string },
  now = new Date(),
) {
  if (!isInviteTokenFormat(token)) return null;
  const email = normalizeEmail(user.email);
  const [link] = await db
    .update(inviteLinks)
    .set({ usedAt: now, usedBy: user.id, usedEmail: email })
    .where(usable(token, now))
    .returning({ tripId: inviteLinks.tripId, createdBy: inviteLinks.createdBy });
  if (!link) return null;
  await db.insert(invites).values({ email, invitedBy: link.createdBy }).onConflictDoNothing();
  if (link.tripId) await joinTripAsEditor(db, link.tripId, user.id);
  return { tripId: link.tripId };
}
