import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { and, eq, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { shareLinks } from "@/db/schema";

import type { Actor } from "./permissions";

// 密碼分享（里程碑二 T19）：訪客憑分享連結與密碼唯讀。
// - 密碼只存雜湊（scrypt，每個連結各自的鹽），驗證在伺服器端。
// - 每個連結連續輸錯 MAX_ATTEMPTS 次就暫停 LOCK_MINUTES 分鐘；暫停期間連正確的密碼也不接受。
// - 通過後發一個簽章 Cookie（只放連結識別碼與發出時間，不放密碼）；每次請求都重新確認連結仍啟用。
// - 訪客能看什麼由權限模組依 Actor 決定，這裡只負責「是不是這個連結的訪客」。

export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
export const GUEST_COOKIE = "tw_share";
export const GUEST_COOKIE_DAYS = 45;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72;

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number }) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 32;

/** 分享連結網址的代號：128 位元隨機值，猜不到。 */
export function newShareSlug() {
  return randomBytes(16).toString("base64url");
}

/** 產生一組好唸、好輸入的密碼（不含容易看錯的 0、O、1、l、I）。 */
export function generateSharePassword(length = 10) {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function checkSharePassword(password: string) {
  if (password.length < MIN_PASSWORD) return `密碼至少要 ${MIN_PASSWORD} 個字元`;
  if (password.length > MAX_PASSWORD) return `密碼最多 ${MAX_PASSWORD} 個字元`;
  return null;
}

export async function hashSharePassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize("NFKC"), salt, KEY_LENGTH, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifySharePassword(password: string, stored: string) {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await scryptAsync(password.normalize("NFKC"), Buffer.from(salt, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export type UnlockResult =
  | { ok: true; token: string }
  | { ok: false; reason: "unavailable" }
  | { ok: false; reason: "wrong"; remaining: number }
  | { ok: false; reason: "locked"; until: Date };

/** 以密碼解鎖分享連結。連結不存在與已停用回同一個結果，不透露連結是否存在。 */
export async function unlockShareLink(db: Db, slug: string, password: string, now = new Date()): Promise<UnlockResult> {
  return db.transaction(async (tx) => {
    // 鎖住這一列，同時送出的多次嘗試依序計數，不會被繞過上限。
    const [link] = await tx.select().from(shareLinks).where(eq(shareLinks.slug, slug)).for("update");
    if (!link || !link.enabled) return { ok: false, reason: "unavailable" } as const;
    if (link.lockedUntil && link.lockedUntil > now) return { ok: false, reason: "locked", until: link.lockedUntil } as const;

    if (await verifySharePassword(password, link.passwordHash)) {
      await tx.update(shareLinks).set({ failedAttempts: 0, lockedUntil: null }).where(eq(shareLinks.id, link.id));
      return { ok: true, token: signGuestToken(link.id, now) } as const;
    }

    const failed = link.failedAttempts + 1;
    if (failed >= MAX_ATTEMPTS) {
      const until = new Date(now.getTime() + LOCK_MINUTES * 60_000);
      await tx.update(shareLinks).set({ failedAttempts: 0, lockedUntil: until }).where(eq(shareLinks.id, link.id));
      return { ok: false, reason: "locked", until } as const;
    }
    await tx
      .update(shareLinks)
      .set({ failedAttempts: sql`${shareLinks.failedAttempts} + 1` })
      .where(eq(shareLinks.id, link.id));
    return { ok: false, reason: "wrong", remaining: MAX_ATTEMPTS - failed } as const;
  });
}

/** 由分享連結與 Cookie 取得訪客身分；簽章不符、過期、連結停用或不是這個連結的 Cookie 都回 null。 */
export async function guestActorFor(
  db: Db,
  slug: string,
  token: string | undefined,
  now = new Date(),
): Promise<Extract<Actor, { kind: "guest" }> | null> {
  const linkId = token ? readGuestToken(token, now) : null;
  if (!linkId) return null;
  const [link] = await db
    .select({ tripId: shareLinks.tripId, revealFields: shareLinks.revealFields })
    .from(shareLinks)
    .where(and(eq(shareLinks.id, linkId), eq(shareLinks.slug, slug), eq(shareLinks.enabled, true)));
  if (!link) return null;
  return { kind: "guest", tripId: link.tripId, revealFields: link.revealFields };
}

/** 分享連結是否存在且啟用（顯示密碼畫面前用；不回傳任何行程資料）。 */
export async function shareLinkAvailable(db: Db, slug: string) {
  const [link] = await db
    .select({ id: shareLinks.id })
    .from(shareLinks)
    .where(and(eq(shareLinks.slug, slug), eq(shareLinks.enabled, true)));
  return !!link;
}

// ---------- 簽章 Cookie ----------

function signingKey() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("缺少登入用的密鑰設定，無法發出訪客憑證");
  // 與登入用的金鑰分開用途：以固定標籤衍生出另一把。
  return createHmac("sha256", secret).update("tripworld-share-guest-v1").digest();
}

function mac(payload: string) {
  return createHmac("sha256", signingKey()).update(payload).digest("base64url");
}

export function signGuestToken(linkId: string, now = new Date()) {
  const payload = `${linkId}.${now.getTime()}`;
  return `${payload}.${mac(payload)}`;
}

export function readGuestToken(token: string, now = new Date()) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [linkId, issued, signature] = parts;
  const expected = Buffer.from(mac(`${linkId}.${issued}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const issuedAt = Number(issued);
  if (!Number.isFinite(issuedAt) || issuedAt > now.getTime() + 60_000) return null;
  if (now.getTime() - issuedAt > GUEST_COOKIE_DAYS * 86_400_000) return null;
  return linkId;
}
