import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { bookings, shareLinks, tripMembers, trips, users } from "@/db/schema";
import { loadMissingSeedsFor } from "@/seed/load";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { createShareLink, removeShareLink, TripRuleError, updateShareLink } from "@/trip/core";
import { listShareLinks } from "@/trip/read";
import { getTravelView } from "@/trip/travel-view";

import { type Actor, getTripAccess } from "./permissions";
import {
  generateSharePassword,
  guestActorFor,
  hashSharePassword,
  LOCK_MINUTES,
  MAX_ATTEMPTS,
  readGuestToken,
  signGuestToken,
  unlockShareLink,
  verifySharePassword,
} from "./share";

process.env.BETTER_AUTH_SECRET ??= "unit-test-only-secret-0123456789abcdef";

describe("分享密碼與訪客憑證", () => {
  it("密碼只存雜湊，每次的鹽不同；驗證正確與錯誤的密碼", async () => {
    const a = await hashSharePassword("lisbon-2027");
    const b = await hashSharePassword("lisbon-2027");
    expect(a).not.toContain("lisbon");
    expect(a).not.toBe(b);
    expect(await verifySharePassword("lisbon-2027", a)).toBe(true);
    expect(await verifySharePassword("lisbon-2028", a)).toBe(false);
    expect(await verifySharePassword("lisbon-2027", "plain-text")).toBe(false);
  });

  it("產生的密碼長度正確、不含容易看錯的字", () => {
    const password = generateSharePassword();
    expect(password).toHaveLength(10);
    expect(password).not.toMatch(/[0O1lI]/);
  });

  it("訪客憑證有簽章：竄改、過期、來自未來都不接受", () => {
    const now = new Date("2027-02-03T00:00:00Z");
    const token = signGuestToken("11111111-1111-4111-8111-111111111111", now);
    expect(readGuestToken(token, now)).toBe("11111111-1111-4111-8111-111111111111");
    expect(readGuestToken(token.replace("11111111-1111", "22222222-2222"), now)).toBeNull();
    expect(readGuestToken(`${token}x`, now)).toBeNull();
    expect(readGuestToken(token, new Date("2027-04-01T00:00:00Z"))).toBeNull();
    expect(readGuestToken(token, new Date("2027-02-02T00:00:00Z"))).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("分享連結", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  let otherTripId: string;
  const owner: Actor = { kind: "user", userId: "s-owner", isAdmin: false };
  const family: Actor = { kind: "user", userId: "s-family", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "s-owner", name: "擁有者", email: "owner@example.com" },
      { id: "s-family", name: "家人", email: "family@example.com" },
    ]);
    await loadMissingSeedsFor(db, "s-owner");
    const rows = await db
      .select({ id: trips.id, title: trips.title })
      .from(trips)
      .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
      .where(eq(tripMembers.userId, "s-owner"));
    tripId = rows.find((r) => r.title.includes("廣島"))!.id;
    otherTripId = rows.find((r) => r.id !== tripId)!.id;
    await db.insert(tripMembers).values({ tripId, userId: "s-family", role: "editor" });
    await db
      .update(bookings)
      .set({ confirmationCode: "QX7Z2P", costAmount: "32000", costCurrency: "TWD", note: "座位 32A，訂位代號 QX7Z2P" })
      .where(and(eq(bookings.tripId, tripId), eq(bookings.flightNumber, "CI112")));
  });
  afterAll(async () => cleanup());

  it("建立：密碼太短被拒；資料庫只有雜湊；預設全部隱藏；只有擁有者看得到列表", async () => {
    await expect(createShareLink(db, tripId, { password: "short" })).rejects.toThrow(TripRuleError);
    const link = await createShareLink(db, tripId, { label: "給爸媽", password: "hiroshima-2026" });
    expect(link.slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const [row] = await db.select().from(shareLinks).where(eq(shareLinks.id, link.id));
    expect(row.passwordHash).not.toContain("hiroshima");
    expect(row.revealFields).toEqual([]);
    const list = (await listShareLinks(db, owner, tripId))!;
    expect(list.map((l) => l.label)).toContain("給爸媽");
    expect(JSON.stringify(list)).not.toContain(row.passwordHash);
    expect(await listShareLinks(db, family, tripId)).toBeNull();
    expect((await getTripAccess(db, family, tripId)).can("trip.manageShare")).toBe(false);
  });

  it("訪客只看得到這趟行程，訂位代號、費用、備註預設隱藏，擁有者開放後才看得到", async () => {
    const link = await createShareLink(db, tripId, { password: "hiroshima-2026" });
    const unlocked = await unlockShareLink(db, link.slug, "hiroshima-2026");
    expect(unlocked.ok).toBe(true);
    const token = unlocked.ok ? unlocked.token : "";
    const guest = (await guestActorFor(db, link.slug, token))!;
    expect(guest).toMatchObject({ kind: "guest", tripId });

    const view = (await getTravelView(db, guest, tripId))!;
    expect(view.canEdit).toBe(false);
    const flight = view.arrangements.find((a) => a.number === "CI112")!;
    expect(flight.carrier).toBe("中華航空");
    expect(flight.confirmationCode).toBeUndefined();
    expect(flight.costAmount).toBeUndefined();
    expect(flight.note).toBeUndefined();
    expect(JSON.stringify(view)).not.toMatch(/QX7Z2P|32000|32A/);
    expect(await getTravelView(db, guest, otherTripId)).toBeNull();
    expect((await getTripAccess(db, guest, tripId)).can("trip.edit")).toBe(false);

    await updateShareLink(db, tripId, link.id, { revealFields: ["confirmationCode"] });
    const revealed = (await getTravelView(db, (await guestActorFor(db, link.slug, token))!, tripId))!;
    const again = revealed.arrangements.find((a) => a.number === "CI112")!;
    expect(again.confirmationCode).toBe("QX7Z2P");
    expect(again.costAmount).toBeUndefined();
    expect(again.note).toBeUndefined();
  });

  it(`連續輸錯 ${MAX_ATTEMPTS} 次暫停 ${LOCK_MINUTES} 分鐘，暫停期間正確密碼也不接受；之後恢復`, async () => {
    const link = await createShareLink(db, tripId, { password: "correct-horse" });
    const now = new Date("2027-01-10T10:00:00Z");
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      expect(await unlockShareLink(db, link.slug, "wrong-guess", now)).toEqual({ ok: false, reason: "wrong", remaining: MAX_ATTEMPTS - i });
    }
    const locked = await unlockShareLink(db, link.slug, "wrong-guess", now);
    expect(locked).toMatchObject({ ok: false, reason: "locked" });
    const later = new Date(now.getTime() + 5 * 60_000);
    expect(await unlockShareLink(db, link.slug, "correct-horse", later)).toMatchObject({ ok: false, reason: "locked" });
    expect((await listShareLinks(db, owner, tripId, later))!.find((l) => l.id === link.id)!.lockedUntil).not.toBeNull();
    const after = new Date(now.getTime() + (LOCK_MINUTES + 1) * 60_000);
    expect((await unlockShareLink(db, link.slug, "correct-horse", after)).ok).toBe(true);
  });

  it("同時送出的錯誤嘗試也依序計數，不會超過上限", async () => {
    const link = await createShareLink(db, tripId, { password: "correct-horse" });
    const results = await Promise.all(Array.from({ length: 8 }, () => unlockShareLink(db, link.slug, "wrong-guess")));
    expect(results.filter((r) => !r.ok && r.reason === "wrong")).toHaveLength(MAX_ATTEMPTS - 1);
    expect(await unlockShareLink(db, link.slug, "correct-horse")).toMatchObject({ ok: false, reason: "locked" });
  });

  it("停用或刪除後，舊的憑證立即失效；不存在與已停用的回應相同", async () => {
    const link = await createShareLink(db, tripId, { password: "correct-horse" });
    const unlocked = await unlockShareLink(db, link.slug, "correct-horse");
    const token = unlocked.ok ? unlocked.token : "";
    await updateShareLink(db, tripId, link.id, { enabled: false });
    expect(await guestActorFor(db, link.slug, token)).toBeNull();
    expect(await unlockShareLink(db, link.slug, "correct-horse")).toEqual({ ok: false, reason: "unavailable" });
    expect(await unlockShareLink(db, "no-such-link-000000000", "correct-horse")).toEqual({ ok: false, reason: "unavailable" });
    await updateShareLink(db, tripId, link.id, { enabled: true });
    expect(await guestActorFor(db, link.slug, token)).not.toBeNull();
    // 別的連結的憑證不能拿來用
    const other = await createShareLink(db, tripId, { password: "correct-horse" });
    expect(await guestActorFor(db, other.slug, token)).toBeNull();
    await removeShareLink(db, tripId, link.id);
    expect(await guestActorFor(db, link.slug, token)).toBeNull();
    // 只能動同一趟行程的連結
    await expect(removeShareLink(db, otherTripId, other.id)).rejects.toThrow("找不到這個分享連結");
  });
});
