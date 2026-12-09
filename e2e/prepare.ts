import { createHmac } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import { createAuth } from "@/auth/auth";
import { parseAdminEmails } from "@/auth/invites";
import { createDb } from "@/db/client";

import { E2E_FAMILY_EMAIL, E2E_FAMILY_STORAGE, E2E_PORT, E2E_SECRET, E2E_STORAGE, e2eDatabaseUrl } from "./env";

// 端對端測試前的準備：重建測試資料庫、套用遷移、建立一位已登入的使用者，
// 並把登入狀態（工作階段 cookie）寫成 Playwright 可載入的檔案。
// 這樣測試不必真的走 Google 登入，正式程式裡也不需要任何測試用的後門。
async function main() {
  const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
  await admin.query("drop database if exists tripworld_e2e with (force)");
  await admin.query("create database tripworld_e2e");
  await admin.end();

  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 2 });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  const auth = createAuth({
    db: createDb(pool),
    secret: E2E_SECRET,
    baseURL: `http://localhost:${E2E_PORT}`,
    google: { clientId: "e2e-fake-client", clientSecret: "e2e-fake-secret" },
    adminEmails: parseAdminEmails("e2e-owner@example.com"),
  });
  const ctx = await auth.$context;
  const signIn = async (email: string, name: string, accountId: string, file: string) => {
    const { user } = await ctx.internalAdapter.createOAuthUser(
      { email, name, emailVerified: true },
      { providerId: "google", accountId },
    );
    const session = await ctx.internalAdapter.createSession(user.id);
    // Better Auth 的工作階段 cookie：權杖加上以密鑰計算的簽章。
    const signature = createHmac("sha256", E2E_SECRET).update(session.token).digest("base64");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        cookies: [
          {
            name: "better-auth.session_token",
            value: encodeURIComponent(`${session.token}.${signature}`),
            domain: "localhost",
            path: "/",
            expires: -1,
            httpOnly: true,
            secure: false,
            sameSite: "Lax",
          },
        ],
        origins: [],
      }),
    );
  };
  await signIn("e2e-owner@example.com", "測試擁有者", "e2e-owner", E2E_STORAGE);
  // 家人：在邀請名單內、已登入過，可被加為同行編輯者。
  await pool.query("insert into invite (email) values ($1)", [E2E_FAMILY_EMAIL]);
  await signIn(E2E_FAMILY_EMAIL, "測試家人", "e2e-family", E2E_FAMILY_STORAGE);
  await pool.end();
  console.log("端對端測試資料庫與登入狀態已就緒");
}

main().catch((error: unknown) => {
  console.error("準備失敗：", error instanceof Error ? error.message : "未知錯誤");
  process.exit(1);
});
