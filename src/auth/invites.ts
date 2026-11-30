import { asc, eq } from "drizzle-orm";
import { z } from "zod";

import type { Db } from "@/db/client";
import { invites } from "@/db/schema";

import { type Actor, assertAdmin } from "./permissions";

// 邀請名單：只有名單內的信箱可以建立帳號與登入。
// 管理者信箱（環境變數 ADMIN_EMAILS，以逗號分隔）不必在名單內，是第一位使用者的入口。

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function parseAdminEmails(value: string | undefined): ReadonlySet<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map(normalizeEmail)
      .filter((email) => email.length > 0),
  );
}

export async function isEmailAllowed(db: Db, email: string, adminEmails: ReadonlySet<string>) {
  const normalized = normalizeEmail(email);
  if (adminEmails.has(normalized)) return true;
  const [row] = await db.select({ email: invites.email }).from(invites).where(eq(invites.email, normalized));
  return !!row;
}

export class InviteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InviteError";
  }
}

const emailSchema = z.email();

export async function addInvite(db: Db, actor: Actor, email: string) {
  assertAdmin(actor);
  const parsed = emailSchema.safeParse(normalizeEmail(email));
  if (!parsed.success) throw new InviteError("信箱格式不正確");
  await db.insert(invites).values({ email: parsed.data, invitedBy: actor.userId }).onConflictDoNothing();
  return parsed.data;
}

/** 移出名單。已建立的帳號保留，但之後無法再登入（見 auth.ts）。 */
export async function removeInvite(db: Db, actor: Actor, email: string) {
  assertAdmin(actor);
  await db.delete(invites).where(eq(invites.email, normalizeEmail(email)));
}

export async function listInvites(db: Db, actor: Actor) {
  assertAdmin(actor);
  return db.select().from(invites).orderBy(asc(invites.email));
}
