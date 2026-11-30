import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { accounts, invites, sessions, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { type Auth, createAuth, NOT_INVITED_MESSAGE } from "./auth";
import { parseAdminEmails } from "./invites";

// 不連 Google：直接呼叫 Better Auth 內部建立帳號與工作階段的流程，
// 驗證邀請名單的檢查確實掛在 Google 登入會經過的那兩個步驟上。

describe.skipIf(!testDatabaseUrl)("登入與邀請名單", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let auth: Auth;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    auth = createAuth({
      db,
      secret: "test-secret-test-secret-test-secret-0123",
      baseURL: "http://localhost:3000",
      google: { clientId: "test-client", clientSecret: "test-secret" },
      adminEmails: parseAdminEmails("Owner@Example.com"),
    });
  });

  afterAll(async () => {
    await cleanup();
  });

  const signUpWithGoogle = async (email: string, accountId: string) => {
    const ctx = await auth.$context;
    return ctx.internalAdapter.createOAuthUser(
      { email, name: email.split("@")[0], emailVerified: true, image: null },
      { providerId: "google", accountId },
    );
  };
  const startSession = async (userId: string) => (await auth.$context).internalAdapter.createSession(userId);

  it("名單外的信箱無法建立帳號", async () => {
    await expect(signUpWithGoogle("stranger@example.com", "g-stranger")).rejects.toThrow(NOT_INVITED_MESSAGE);
    expect(await db.select().from(users).where(eq(users.email, "stranger@example.com"))).toEqual([]);
    expect(await db.select().from(accounts).where(eq(accounts.accountId, "g-stranger"))).toEqual([]);
  });

  it("管理者信箱不必在名單內，建立後為管理者；信箱以小寫保存", async () => {
    const { user } = await signUpWithGoogle("OWNER@example.com", "g-owner");
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row).toMatchObject({ email: "owner@example.com", isAdmin: true });
    await expect(startSession(user.id)).resolves.toMatchObject({ userId: user.id });
  });

  it("名單內的信箱可以建立帳號並登入，但不是管理者", async () => {
    await db.insert(invites).values({ email: "family@example.com" });
    const { user } = await signUpWithGoogle("Family@Example.com", "g-family");
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row).toMatchObject({ email: "family@example.com", isAdmin: false });
    await expect(startSession(user.id)).resolves.toMatchObject({ userId: user.id });
  });

  it("被移出名單後，已有帳號也無法再登入", async () => {
    await db.insert(invites).values({ email: "former@example.com" });
    const { user } = await signUpWithGoogle("former@example.com", "g-former");
    await db.delete(invites).where(eq(invites.email, "former@example.com"));
    await expect(startSession(user.id)).rejects.toThrow(NOT_INVITED_MESSAGE);
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);
  });

  it("使用者無法自行設定管理者身分", async () => {
    await db.insert(invites).values({ email: "sneaky@example.com" });
    const ctx = await auth.$context;
    const { user } = await ctx.internalAdapter.createOAuthUser(
      { email: "sneaky@example.com", name: "sneaky", emailVerified: true, isAdmin: true } as never,
      { providerId: "google", accountId: "g-sneaky" },
    );
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row.isAdmin).toBe(false);
  });
});
