import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { inviteLinks, invites, places, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { createTrip } from "@/trip/core";

import {
  createInviteLink,
  findUsableInviteLink,
  hashInviteToken,
  INVITE_LINK_DAYS,
  InviteLinkError,
  listInviteLinks,
  redeemInviteLink,
  revokeInviteLink,
} from "./invite-links";
import { type Actor, PermissionError } from "./permissions";

const ADMIN: Actor = { kind: "user", userId: "u-admin", isAdmin: true };
const OTHER_ADMIN: Actor = { kind: "user", userId: "u-admin2", isAdmin: true };
const MEMBER: Actor = { kind: "user", userId: "u-member", isAdmin: false };

describe.skipIf(!testDatabaseUrl)("一次性邀請連結", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "u-admin", name: "管理者", email: "admin@example.com", isAdmin: true },
      { id: "u-admin2", name: "另一位管理者", email: "admin2@example.com", isAdmin: true },
      { id: "u-member", name: "成員", email: "member@example.com" },
      { id: "u-mom", name: "媽媽", email: "mom@example.com" },
      { id: "u-dad", name: "爸爸", email: "dad@example.com" },
    ]);
    const [city] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
    tripId = await createTrip(db, "u-admin", {
      title: "葡萄牙",
      startDate: "2027-02-03",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: city.id, nights: 3 }],
    });
  });

  afterAll(async () => {
    await cleanup();
  });

  it("只有管理者可以產生；指定行程時必須是該行程的擁有者", async () => {
    await expect(createInviteLink(db, MEMBER, {})).rejects.toThrow(PermissionError);
    await expect(createInviteLink(db, OTHER_ADMIN, { tripId })).rejects.toThrow(PermissionError);
    await expect(createInviteLink(db, ADMIN, { tripId: "not-a-uuid" })).rejects.toThrow(InviteLinkError);
    await expect(createInviteLink(db, ADMIN, { label: "長".repeat(41) })).rejects.toThrow(InviteLinkError);
  });

  it("資料庫只存代碼的雜湊，期限為產生後 7 天", async () => {
    const now = new Date("2026-12-09T00:00:00Z");
    const { id, token, expiresAt } = await createInviteLink(db, ADMIN, { label: " 媽媽 ", tripId }, now);
    expect(INVITE_LINK_DAYS).toBe(7);
    expect(expiresAt.toISOString()).toBe("2026-12-16T00:00:00.000Z");
    const [row] = await db.select().from(inviteLinks).where(eq(inviteLinks.id, id));
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(row.tokenHash).not.toContain(token);
    expect(row.label).toBe("媽媽");
    expect(await findUsableInviteLink(db, token, now)).toEqual({ tripId, tripTitle: "葡萄牙" });
    expect(await findUsableInviteLink(db, token, new Date("2026-12-16T00:00:01Z"))).toBeNull();
  });

  it("使用後信箱加入邀請名單並成為同行編輯者；連結只能用一次", async () => {
    const { token } = await createInviteLink(db, ADMIN, { tripId });
    const result = await redeemInviteLink(db, token, { id: "u-mom", email: "Mom@Example.com" });
    expect(result).toEqual({ tripId });
    expect(await db.select().from(invites).where(eq(invites.email, "mom@example.com"))).toMatchObject([
      { invitedBy: "u-admin" },
    ]);
    const members = await db.select().from(tripMembers).where(eq(tripMembers.userId, "u-mom"));
    expect(members).toMatchObject([{ tripId, role: "editor" }]);

    expect(await redeemInviteLink(db, token, { id: "u-dad", email: "dad@example.com" })).toBeNull();
    expect(await findUsableInviteLink(db, token)).toBeNull();
    expect(await db.select().from(invites).where(eq(invites.email, "dad@example.com"))).toEqual([]);
  });

  it("擁有者自己用了連結，角色仍是擁有者", async () => {
    const { token } = await createInviteLink(db, ADMIN, { tripId });
    await redeemInviteLink(db, token, { id: "u-admin", email: "admin@example.com" });
    const [member] = await db.select().from(tripMembers).where(eq(tripMembers.userId, "u-admin"));
    expect(member.role).toBe("owner");
  });

  it("不指定行程時只加入邀請名單", async () => {
    const { token } = await createInviteLink(db, ADMIN, {});
    expect(await redeemInviteLink(db, token, { id: "u-dad", email: "dad@example.com" })).toEqual({ tripId: null });
    expect(await db.select().from(invites).where(eq(invites.email, "dad@example.com"))).toHaveLength(1);
    expect(await db.select().from(tripMembers).where(eq(tripMembers.userId, "u-dad"))).toEqual([]);
  });

  it("逾期與格式不對的代碼無法使用", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const { token } = await createInviteLink(db, ADMIN, {}, now);
    expect(await redeemInviteLink(db, token, { id: "u-dad", email: "dad@example.com" }, new Date("2026-01-09T00:00:00Z"))).toBeNull();
    expect(await findUsableInviteLink(db, "short")).toBeNull();
    expect(await findUsableInviteLink(db, undefined)).toBeNull();
  });

  it("管理者可以撤銷尚未使用的連結；已使用的保留作紀錄", async () => {
    const { id, token } = await createInviteLink(db, ADMIN, { label: "撤銷用" });
    await expect(revokeInviteLink(db, MEMBER, id)).rejects.toThrow(PermissionError);
    await revokeInviteLink(db, ADMIN, id);
    expect(await findUsableInviteLink(db, token)).toBeNull();

    const list = await listInviteLinks(db, ADMIN);
    expect(list.some((link) => link.label === "撤銷用")).toBe(false);
    const used = list.find((link) => link.usedEmail === "mom@example.com")!;
    await revokeInviteLink(db, ADMIN, used.id);
    expect((await listInviteLinks(db, ADMIN)).some((link) => link.id === used.id)).toBe(true);
    await expect(listInviteLinks(db, MEMBER)).rejects.toThrow(PermissionError);
  });
});
