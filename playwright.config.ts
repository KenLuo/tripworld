import { defineConfig, devices } from "@playwright/test";

import { E2E_PORT, E2E_STORAGE, serverEnv } from "./e2e/env";

// 端對端測試：對建置好的網站（npm run build 之後）執行。
// 執行方式：npm run test:e2e（需要 TEST_DATABASE_URL）。
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? "list" : [["list"]],
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    storageState: E2E_STORAGE,
    trace: "off",
  },
  projects: [{ name: "手機", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: `npx next start -p ${E2E_PORT}`,
    port: E2E_PORT,
    reuseExistingServer: false,
    env: serverEnv(),
    timeout: 60_000,
  },
});
