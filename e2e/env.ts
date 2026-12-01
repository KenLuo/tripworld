// 端對端測試共用的設定。這些是只在測試用的假值，不是任何真實服務的金鑰。
export const E2E_PORT = 3100;
export const E2E_SECRET = "e2e-only-secret-not-used-anywhere-else-0123";
export const E2E_STORAGE = "e2e/.auth/user.json";
export const E2E_CRON_SECRET = "e2e-only-cron-secret";

/** 由 TEST_DATABASE_URL（可建立資料庫的帳號）推出端對端測試專用的資料庫。 */
export function e2eDatabaseUrl() {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("TEST_DATABASE_URL 未設定，無法執行端對端測試");
  const url = new URL(base);
  url.pathname = "/tripworld_e2e";
  return url.toString();
}

export function serverEnv() {
  return {
    DATABASE_URL: e2eDatabaseUrl(),
    BETTER_AUTH_SECRET: E2E_SECRET,
    BETTER_AUTH_URL: `http://localhost:${E2E_PORT}`,
    GOOGLE_CLIENT_ID: "e2e-fake-client",
    GOOGLE_CLIENT_SECRET: "e2e-fake-secret",
    ADMIN_EMAILS: "e2e-owner@example.com",
    CRON_SECRET: E2E_CRON_SECRET,
  };
}
