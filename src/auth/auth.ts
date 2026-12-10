import { createHash } from "node:crypto";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { oAuthProxy } from "better-auth/plugins";
import { eq } from "drizzle-orm";

import { type Db, getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { users } from "@/db/schema";

import { findUsableInviteLink, isInviteTokenFormat, redeemInviteLink } from "./invite-links";
import { isEmailAllowed, normalizeEmail, parseAdminEmails } from "./invites";

// 登入：Better Auth 加 Google 登入，邀請制。
// - 建立帳號前檢查邀請名單；名單外的信箱建立不了帳號。
// - 每次登入（建立工作階段）前再檢查一次；被移出名單的人無法再登入。
// - 管理者身分只在建立帳號時依 ADMIN_EMAILS 設定，使用者無法自行修改。
// - 一次性邀請連結（invite-links.ts）：開始登入時代碼由瀏覽器送來，伺服器確認可用後放進
//   OAuth 狀態的伺服器區（瀏覽器改不了），Google 回來後名單外的信箱也能建立帳號；
//   建立工作階段前使用連結，信箱加入名單、有指定行程時成為同行編輯者。

export const NOT_INVITED_MESSAGE = "這個信箱不在邀請名單內，請聯絡行程擁有者";
/** 名單外登入的錯誤代碼。帶代碼，Google 登入回來時才會轉回登入頁（`/login?error=not_invited`），而不是顯示原始錯誤。 */
export const NOT_INVITED_CODE = "not_invited";
export const INVITE_LINK_INVALID_MESSAGE = "這個邀請連結已使用過或已過期，請向邀請你的人要一個新的";

/** 這次 Google 登入帶著的邀請連結代碼（只認伺服器放進去的）。不在登入流程中時為 null。 */
async function inviteTokenInFlow() {
  try {
    const token = (await getOAuthState())?.serverContext?.inviteToken;
    return isInviteTokenFormat(token) ? token : null;
  } catch {
    return null;
  }
}

export type AuthConfig = {
  db: Db;
  secret: string;
  baseURL: string;
  google: { clientId: string; clientSecret: string };
  adminEmails: ReadonlySet<string>;
  /** 額外信任的來源（預覽部署的個別網址）。 */
  trustedOrigins?: string[];
  /**
   * 預覽網址的 Google 登入改經正式網站（oAuthProxy）：Google 只接受登記過的重新導向網址，
   * 預覽網址每個分支不同。正式與預覽環境都要設定，且 secret 相同。
   */
  oauthProxy?: { productionURL: string; secret: string };
};

export function createAuth(config: AuthConfig) {
  const { db, adminEmails } = config;
  const assertAllowed = async (email: string) => {
    if (!(await isEmailAllowed(db, email, adminEmails))) {
      throw new APIError("FORBIDDEN", { message: NOT_INVITED_MESSAGE, code: NOT_INVITED_CODE });
    }
  };

  // 開始 Google 登入時：帶了邀請連結代碼的，確認可用後交給伺服器保管，隨 OAuth 狀態往返。
  const inviteLinkPlugin = {
    id: "tripworld-invite-link",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === "/sign-in/social",
          handler: createAuthMiddleware(async (ctx) => {
            const token = (ctx.body as { additionalData?: { inviteToken?: unknown } } | undefined)?.additionalData
              ?.inviteToken;
            if (token === undefined) return;
            if (!(await findUsableInviteLink(db, token))) {
              throw new APIError("FORBIDDEN", { message: INVITE_LINK_INVALID_MESSAGE });
            }
            await addOAuthServerContext({ inviteToken: token });
          }),
        },
      ],
    },
  };

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: config.trustedOrigins,
    // 明確開啟來源檢查：Better Auth 在測試環境預設略過，這樣測試與正式環境的行為一致。
    advanced: { disableOriginCheck: false },
    // 登入失敗一律回到登入頁並帶錯誤代碼。未設定時，Better Auth 在正式環境會轉到 `/?error=…`，
    // 已登入的人接著被首頁轉到行程列表，看起來像登入成功（預覽網址代轉失敗時就是這樣）。
    onAPIError: { errorURL: "/login" },
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: { clientId: config.google.clientId, clientSecret: config.google.clientSecret },
    },
    user: {
      additionalFields: {
        isAdmin: { type: "boolean", defaultValue: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const token = await inviteTokenInFlow();
            if (!token || !(await findUsableInviteLink(db, token))) await assertAllowed(user.email);
            return {
              data: {
                ...user,
                email: normalizeEmail(user.email),
                isAdmin: adminEmails.has(normalizeEmail(user.email)),
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [user] = await db
              .select({ email: users.email })
              .from(users)
              .where(eq(users.id, session.userId));
            if (!user) throw new APIError("FORBIDDEN", { message: NOT_INVITED_MESSAGE, code: NOT_INVITED_CODE });
            const token = await inviteTokenInFlow();
            if (token) await redeemInviteLink(db, token, { id: session.userId, email: user.email });
            await assertAllowed(user.email);
          },
        },
      },
    },
    // nextCookies 必須放最後。
    plugins: config.oauthProxy
      ? [
          inviteLinkPlugin,
          oAuthProxy({ productionURL: config.oauthProxy.productionURL, secret: config.oauthProxy.secret }),
          nextCookies(),
        ]
      : [inviteLinkPlugin, nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let auth: Auth | undefined;

const REQUIRED_ENV = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const;

/**
 * 這個環境是否設定了登入。沒有設定時（例如本機沒填登入變數），
 * 頁面一律視為未登入，登入端點回應「尚未設定」，而不是整頁出錯。
 */
export function isAuthConfigured() {
  return REQUIRED_ENV.every((name) => !!process.env[name]);
}

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 未設定`);
  return value;
}

type Env = Partial<Record<string, string>>;

/**
 * 依部署環境決定登入的網址設定。`BETTER_AUTH_URL` 一律是正式網址。
 * - 設了 `OAUTH_PROXY_SECRET` 的預覽部署：網站網址改用分支網址（`VERCEL_BRANCH_URL`），
 *   部署的個別網址（`VERCEL_URL`）列為信任來源，Google 登入經正式網站代轉。
 * - 正式環境設了 `OAUTH_PROXY_SECRET`：啟用代轉，負責接收 Google 回來的請求再轉回預覽網址。
 * - 沒設 `OAUTH_PROXY_SECRET`：與原本相同，只在 `BETTER_AUTH_URL` 登入。
 */
export function resolveAuthUrls(env: Env) {
  const productionURL = env.BETTER_AUTH_URL ?? "";
  // 貼上環境變數時常多帶空白或換行；兩邊差一個字元，正式網站就解不開預覽網址送來的資料。
  const secret = env.OAUTH_PROXY_SECRET?.trim();
  if (!secret) return { baseURL: productionURL, trustedOrigins: [] as string[], oauthProxy: undefined };
  const oauthProxy = { productionURL, secret };
  if (env.VERCEL_ENV === "preview" && env.VERCEL_BRANCH_URL) {
    return {
      baseURL: `https://${env.VERCEL_BRANCH_URL}`,
      trustedOrigins: env.VERCEL_URL ? [`https://${env.VERCEL_URL}`] : [],
      oauthProxy,
    };
  }
  return { baseURL: productionURL, trustedOrigins: [] as string[], oauthProxy };
}

/**
 * 預覽部署的登入設定缺了什麼。缺了代轉設定時，預覽網址的登入會以正式網址為準：
 * Google 回到正式網站後找不到登入狀態（`state_mismatch`），看不出是預覽環境沒設定。
 * 回傳可直接顯示的說明；設定完整或不是預覽部署時為 null。
 */
export function previewAuthProblem(env: Env): string | null {
  if (env.VERCEL_ENV !== "preview") return null;
  if (!env.OAUTH_PROXY_SECRET?.trim()) {
    return "預覽環境讀不到 OAUTH_PROXY_SECRET：請在 Vercel 的 Preview 環境變數加入（與 Production 相同），並重新部署這個預覽網址";
  }
  if (!env.VERCEL_BRANCH_URL) {
    return "預覽環境讀不到 VERCEL_BRANCH_URL：請在 Vercel 開啟「Automatically expose System Environment Variables」並重新部署";
  }
  return null;
}

/**
 * 登入設定的檢查結果，供 `/api/health/auth` 比對正式與預覽環境。
 * 代轉密碼只給指紋（SHA-256 的前 8 碼），兩邊相同才代表密碼一致；不輸出密碼本身。
 */
export function authDiagnostics(env: Env) {
  const urls = resolveAuthUrls(env);
  const secret = env.OAUTH_PROXY_SECRET?.trim();
  return {
    environment: env.VERCEL_ENV ?? "local",
    configured: REQUIRED_ENV.every((name) => !!env[name]),
    siteURL: urls.baseURL,
    productionURL: env.BETTER_AUTH_URL ?? null,
    oauthProxy: !!urls.oauthProxy,
    proxySecretFingerprint: secret ? createHash("sha256").update(secret).digest("hex").slice(0, 8) : null,
    problem: previewAuthProblem(env),
  };
}

/** 應用程式使用的登入服務。第一次使用時才讀取環境變數，建置階段不需要金鑰。 */
export function getAuth(): Auth {
  if (auth) return auth;
  requireEnv("BETTER_AUTH_URL");
  const urls = resolveAuthUrls(process.env);
  auth = createAuth({
    db: getDb(),
    secret: requireEnv("BETTER_AUTH_SECRET"),
    baseURL: urls.baseURL,
    trustedOrigins: urls.trustedOrigins,
    oauthProxy: urls.oauthProxy,
    google: {
      clientId: requireEnv("GOOGLE_CLIENT_ID"),
      clientSecret: requireEnv("GOOGLE_CLIENT_SECRET"),
    },
    adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  });
  return auth;
}
