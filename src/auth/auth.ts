import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { eq } from "drizzle-orm";

import { type Db, getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { users } from "@/db/schema";

import { isEmailAllowed, normalizeEmail, parseAdminEmails } from "./invites";

// 登入：Better Auth 加 Google 登入，邀請制。
// - 建立帳號前檢查邀請名單；名單外的信箱建立不了帳號。
// - 每次登入（建立工作階段）前再檢查一次；被移出名單的人無法再登入。
// - 管理者身分只在建立帳號時依 ADMIN_EMAILS 設定，使用者無法自行修改。

export const NOT_INVITED_MESSAGE = "這個信箱不在邀請名單內，請聯絡行程擁有者";

export type AuthConfig = {
  db: Db;
  secret: string;
  baseURL: string;
  google: { clientId: string; clientSecret: string };
  adminEmails: ReadonlySet<string>;
};

export function createAuth(config: AuthConfig) {
  const { db, adminEmails } = config;
  const assertAllowed = async (email: string) => {
    if (!(await isEmailAllowed(db, email, adminEmails))) {
      throw new APIError("FORBIDDEN", { message: NOT_INVITED_MESSAGE });
    }
  };

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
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
            await assertAllowed(user.email);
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
            if (!user) throw new APIError("FORBIDDEN", { message: NOT_INVITED_MESSAGE });
            await assertAllowed(user.email);
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let auth: Auth | undefined;

const REQUIRED_ENV = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const;

/**
 * 這個環境是否設定了登入。預覽部署目前沒有登入用的環境變數，
 * 此時頁面一律視為未登入，登入端點回應「尚未設定」，而不是整頁出錯。
 */
export function isAuthConfigured() {
  return REQUIRED_ENV.every((name) => !!process.env[name]);
}

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 未設定`);
  return value;
}

/** 應用程式使用的登入服務。第一次使用時才讀取環境變數，建置階段不需要金鑰。 */
export function getAuth(): Auth {
  if (auth) return auth;
  auth = createAuth({
    db: getDb(),
    secret: requireEnv("BETTER_AUTH_SECRET"),
    baseURL: requireEnv("BETTER_AUTH_URL"),
    google: {
      clientId: requireEnv("GOOGLE_CLIENT_ID"),
      clientSecret: requireEnv("GOOGLE_CLIENT_SECRET"),
    },
    adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  });
  return auth;
}
