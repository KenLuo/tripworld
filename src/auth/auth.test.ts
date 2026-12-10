import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Db } from "@/db/client";
import { accounts, invites, places, sessions, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { createTrip } from "@/trip/core";

import { type Auth, authDiagnostics, createAuth, NOT_INVITED_MESSAGE, previewAuthProblem, resolveAuthUrls } from "./auth";
import { createInviteLink } from "./invite-links";
import { parseAdminEmails } from "./invites";
import type { Actor } from "./permissions";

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

describe("預覽網址的登入設定", () => {
  const base = { BETTER_AUTH_URL: "https://trip.example" };

  it("沒有代轉密碼時與原本相同，只在正式網址登入", () => {
    expect(resolveAuthUrls({ ...base, VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "p-git-x.vercel.app" })).toEqual({
      baseURL: "https://trip.example",
      trustedOrigins: [],
      oauthProxy: undefined,
    });
  });

  it("預覽部署改用分支網址，個別部署網址列為信任來源，登入經正式網站代轉", () => {
    expect(
      resolveAuthUrls({
        ...base,
        OAUTH_PROXY_SECRET: "proxy",
        VERCEL_ENV: "preview",
        VERCEL_BRANCH_URL: "p-git-x.vercel.app",
        VERCEL_URL: "p-abc123.vercel.app",
      }),
    ).toEqual({
      baseURL: "https://p-git-x.vercel.app",
      trustedOrigins: ["https://p-abc123.vercel.app"],
      oauthProxy: { productionURL: "https://trip.example", secret: "proxy" },
    });
  });

  it("代轉密碼去掉前後空白，避免貼上環境變數時多帶換行造成兩邊不一致", () => {
    expect(resolveAuthUrls({ ...base, OAUTH_PROXY_SECRET: " proxy\n", VERCEL_ENV: "production" }).oauthProxy).toEqual({
      productionURL: "https://trip.example",
      secret: "proxy",
    });
    expect(resolveAuthUrls({ ...base, OAUTH_PROXY_SECRET: " \n", VERCEL_ENV: "production" }).oauthProxy).toBeUndefined();
  });

  it("預覽部署缺代轉設定時說明原因，正式環境與設定完整的預覽不擋", () => {
    const preview = { ...base, VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "p-git-x.vercel.app" };
    expect(previewAuthProblem(preview)).toContain("OAUTH_PROXY_SECRET");
    expect(previewAuthProblem({ ...preview, OAUTH_PROXY_SECRET: "proxy", VERCEL_BRANCH_URL: undefined })).toContain(
      "VERCEL_BRANCH_URL",
    );
    expect(previewAuthProblem({ ...preview, OAUTH_PROXY_SECRET: "proxy" })).toBeNull();
    expect(previewAuthProblem({ ...base, VERCEL_ENV: "production" })).toBeNull();
  });

  it("檢查結果只給密碼指紋：兩邊密碼相同時指紋相同，且不含密碼本身", () => {
    const secret = "proxy-secret-proxy-secret-proxy-secret-01";
    const prod = authDiagnostics({ ...base, OAUTH_PROXY_SECRET: secret, VERCEL_ENV: "production" });
    const prev = authDiagnostics({
      ...base,
      OAUTH_PROXY_SECRET: `${secret}\n`,
      VERCEL_ENV: "preview",
      VERCEL_BRANCH_URL: "p-git-x.vercel.app",
    });
    expect(prod.proxySecretFingerprint).toMatch(/^[0-9a-f]{8}$/);
    expect(prev.proxySecretFingerprint).toBe(prod.proxySecretFingerprint);
    expect(prev).toMatchObject({ environment: "preview", siteURL: "https://p-git-x.vercel.app", oauthProxy: true, problem: null });
    expect(JSON.stringify(prod)).not.toContain(secret);
    expect(authDiagnostics({ ...base, VERCEL_ENV: "preview" })).toMatchObject({ oauthProxy: false, proxySecretFingerprint: null });
  });

  it("正式環境維持正式網址，啟用代轉以接收 Google 回來的請求", () => {
    expect(resolveAuthUrls({ ...base, OAUTH_PROXY_SECRET: "proxy", VERCEL_ENV: "production" })).toEqual({
      baseURL: "https://trip.example",
      trustedOrigins: [],
      oauthProxy: { productionURL: "https://trip.example", secret: "proxy" },
    });
  });
});

// 不連 Google：Google 換取權杖的請求以假的回應代替，其餘走 Better Auth 真正的流程。
describe.skipIf(!testDatabaseUrl)("預覽網址經正式網站代轉 Google 登入", () => {
  const PROD = "https://trip.example";
  const PREVIEW = "https://trip-git-ai-issue-1.vercel.app";
  const google = { clientId: "test-client", clientSecret: "test-secret" };
  const adminEmails = parseAdminEmails("owner@example.com");
  let db: Db;
  let cleanup: () => Promise<void>;
  let production: Auth;
  let preview: Auth;
  let withoutProxy: Auth;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    const oauthProxy = { productionURL: PROD, secret: "proxy-secret-proxy-secret-proxy-secret-01" };
    production = createAuth({ db, secret: "prod-secret-prod-secret-prod-secret-0123", baseURL: PROD, google, adminEmails, oauthProxy });
    preview = createAuth({ db, secret: "prev-secret-prev-secret-prev-secret-0123", baseURL: PREVIEW, google, adminEmails, oauthProxy });
    withoutProxy = createAuth({ db, secret: "prev-secret-prev-secret-prev-secret-0123", baseURL: PROD, google, adminEmails });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await cleanup();
  });

  const signIn = (auth: Auth, origin: string) =>
    auth.handler(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: "POST",
        // 瀏覽器在網站上通常已有其他 cookie（例如 Vercel 的部署保護），來源檢查只在帶 cookie 時進行。
        headers: { "content-type": "application/json", origin, cookie: "visited=1" },
        body: JSON.stringify({ provider: "google", callbackURL: "/", errorCallbackURL: "/login" }),
      }),
    );

  it("沒有代轉時，在預覽網址按登入會被拒絕（Invalid origin）", async () => {
    const res = await signIn(withoutProxy, PREVIEW);
    expect(res.status).toBe(403);
  });

  it("預覽網址登入：Google 回到正式網站，再帶著加密資料轉回預覽網址建立工作階段", async () => {
    const start = await signIn(preview, PREVIEW);
    expect(start.status).toBe(200);
    const googleUrl = new URL(((await start.json()) as { url: string }).url);
    expect(googleUrl.searchParams.get("redirect_uri")).toBe(`${PROD}/api/auth/callback/google`);

    const idToken = [
      Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url"),
      Buffer.from(
        JSON.stringify({ sub: "g-proxy-owner", email: "owner@example.com", email_verified: true, name: "Owner" }),
      ).toString("base64url"),
      "",
    ].join(".");
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "at", id_token: idToken, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
      }
      return realFetch(input, init);
    });

    const callback = await production.handler(
      new Request(`${PROD}/api/auth/callback/google?code=c&state=${encodeURIComponent(googleUrl.searchParams.get("state")!)}`),
    );
    vi.unstubAllGlobals();
    const back = new URL(callback.headers.get("location")!);
    expect(back.origin).toBe(PREVIEW);
    expect(back.searchParams.get("profile")).toBeTruthy();
    // 正式網站只轉交，不在這一步建立帳號。
    expect(await db.select().from(users).where(eq(users.email, "owner@example.com"))).toEqual([]);

    const done = await preview.handler(new Request(back));
    expect(done.headers.get("location")).toMatch(/^\/$|^https:\/\/trip-git-ai-issue-1\.vercel\.app\/$/);
    expect(done.headers.get("set-cookie")).toContain("session_token");
    const [row] = await db.select().from(users).where(eq(users.email, "owner@example.com"));
    expect(row).toMatchObject({ isAdmin: true });
  });

  /** 從預覽網址開始登入，再以假的 Google 回應呼叫正式網站的回呼，回傳正式網站的轉址。 */
  async function previewToProduction(productionAuth: Auth, email: string) {
    const start = await signIn(preview, PREVIEW);
    const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
    const idToken = [
      Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub: `g-${email}`, email, email_verified: true, name: "Someone" })).toString("base64url"),
      "",
    ].join(".");
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "at", id_token: idToken, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
      }
      return realFetch(input, init);
    });
    try {
      const res = await productionAuth.handler(
        new Request(`${PROD}/api/auth/callback/google?code=c&state=${encodeURIComponent(state)}`),
      );
      return res.headers.get("location")!;
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it("正式網站解不開代轉資料（沒設定或密碼不同）時回到登入頁顯示原因，不會轉到首頁", async () => {
    // 原本 Better Auth 在正式環境會轉到 `/?error=…`，已在正式網站登入的人接著被轉到行程列表，看起來像登入成功。
    const notConfigured = createAuth({ db, secret: "prod-secret-prod-secret-prod-secret-0123", baseURL: PROD, google, adminEmails });
    expect(await previewToProduction(notConfigured, "owner@example.com")).toBe("/login?error=state_mismatch");

    const otherSecret = createAuth({
      db,
      secret: "prod-secret-prod-secret-prod-secret-0123",
      baseURL: PROD,
      google,
      adminEmails,
      oauthProxy: { productionURL: PROD, secret: "another-proxy-secret-another-proxy-secret" },
    });
    expect(await previewToProduction(otherSecret, "owner@example.com")).toBe("/login?error=state_mismatch");
  });

  it("名單外的信箱經代轉登入時，回到預覽網址的登入頁並說明原因", async () => {
    const back = await previewToProduction(production, "stranger@example.com");
    expect(new URL(back).origin).toBe(PREVIEW);
    const done = await preview.handler(new Request(back));
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toMatch(/^\/login\?error=not_invited/);
    expect(await db.select().from(users).where(eq(users.email, "stranger@example.com"))).toEqual([]);
  });
});

// 一次性邀請連結：Google 換取權杖的請求以假的回應代替，其餘走 Better Auth 真正的流程。
describe.skipIf(!testDatabaseUrl)("一次性邀請連結的 Google 登入", () => {
  const ORIGIN = "https://trip.example";
  let db: Db;
  let cleanup: () => Promise<void>;
  let auth: Auth;
  let tripId: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    auth = createAuth({
      db,
      secret: "test-secret-test-secret-test-secret-0123",
      baseURL: ORIGIN,
      google: { clientId: "test-client", clientSecret: "test-secret" },
      adminEmails: parseAdminEmails("owner@example.com"),
    });
    await db.insert(users).values({ id: "u-owner", name: "Owner", email: "owner@example.com", isAdmin: true });
    const [city] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
    tripId = await createTrip(db, "u-owner", {
      title: "葡萄牙",
      startDate: "2027-02-03",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: city.id, nights: 3 }],
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await cleanup();
  });

  const OWNER: Actor = { kind: "user", userId: "u-owner", isAdmin: true };

  /** 按下登入（可帶邀請代碼），再模擬 Google 帶著指定信箱回來。回傳 Google 回來那一步的回應。 */
  const signInWithGoogle = async (email: string, sub: string, body: Record<string, unknown> = {}) => {
    const start = await auth.handler(
      new Request(`${ORIGIN}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ provider: "google", callbackURL: "/trips", errorCallbackURL: "/login", ...body }),
      }),
    );
    if (start.status !== 200) return start;
    const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
    const cookie = start.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const idToken = [
      Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub, email, email_verified: true, name: email })).toString("base64url"),
      "",
    ].join(".");
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "at", id_token: idToken, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
      }
      return realFetch(input, init);
    });
    try {
      return await auth.handler(
        new Request(`${ORIGIN}/api/auth/callback/google?code=c&state=${encodeURIComponent(state)}`, { headers: { cookie } }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it("名單外的人沒有連結無法登入", async () => {
    const res = await signInWithGoogle("stranger@example.com", "g-stranger");
    expect(res.headers.get("set-cookie") ?? "").not.toContain("session_token");
    expect(await db.select().from(users).where(eq(users.email, "stranger@example.com"))).toEqual([]);
  });

  it("名單外的人憑連結以 Google 登入：建立帳號、加入名單、成為同行編輯者", async () => {
    const { token } = await createInviteLink(db, OWNER, { tripId });
    const res = await signInWithGoogle("Mom@Example.com", "g-mom", { additionalData: { inviteToken: token } });
    expect(res.headers.get("set-cookie")).toContain("session_token");
    expect(res.headers.get("location")).toMatch(/\/trips$/);
    const [mom] = await db.select().from(users).where(eq(users.email, "mom@example.com"));
    expect(mom).toMatchObject({ isAdmin: false });
    expect(await db.select().from(invites).where(eq(invites.email, "mom@example.com"))).toHaveLength(1);
    expect(await db.select().from(tripMembers).where(eq(tripMembers.userId, mom.id))).toMatchObject([
      { tripId, role: "editor" },
    ]);
    // 用過的連結不能再用：開始登入就被擋下。
    const again = await signInWithGoogle("dad@example.com", "g-dad", { additionalData: { inviteToken: token } });
    expect(again.status).toBe(403);
    expect(await db.select().from(users).where(eq(users.email, "dad@example.com"))).toEqual([]);
  });

  it("瀏覽器自己塞進 OAuth 狀態的代碼不算數，只認伺服器確認過的", async () => {
    const res = await signInWithGoogle("dad@example.com", "g-dad", {
      additionalData: { serverContext: { inviteToken: "x".repeat(32) } },
    });
    expect(res.headers.get("set-cookie") ?? "").not.toContain("session_token");
    expect(await db.select().from(users).where(eq(users.email, "dad@example.com"))).toEqual([]);
  });
});
