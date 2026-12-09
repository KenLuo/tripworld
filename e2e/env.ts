// 端對端測試共用的設定。這些是只在測試用的假值，不是任何真實服務的金鑰。
export const E2E_PORT = 3100;
export const E2E_SECRET = "e2e-only-secret-not-used-anywhere-else-0123";
export const E2E_STORAGE = "e2e/.auth/user.json";
/** 第二位使用者（家人），測試多人記錄用（里程碑三 T26）。 */
export const E2E_FAMILY_STORAGE = "e2e/.auth/family.json";
export const E2E_FAMILY_EMAIL = "e2e-family@example.com";
export const E2E_CRON_SECRET = "e2e-only-cron-secret";
export const E2E_R2_SECRET = "e2e-only-r2-secret-not-real";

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
    // 示意圖（T23）：假的 R2 設定，只為產生簽章網址；圖片請求由測試攔截回應，不會連到真的儲存服務。
    R2_ACCOUNT_ID: "e2e-account",
    R2_ACCESS_KEY_ID: "e2e-key-id",
    R2_SECRET_ACCESS_KEY: E2E_R2_SECRET,
    R2_BUCKET: "e2e-bucket",
    // 回饋：假的 repo，建立 issue 的請求由 e2e/fake-github.mjs 攔截回應。
    GITHUB_FEEDBACK_TOKEN: "e2e-only-github-token-not-real",
    GITHUB_FEEDBACK_REPO: "e2e-owner/e2e-repo",
  };
}
