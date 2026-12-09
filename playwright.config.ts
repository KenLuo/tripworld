import { resolve } from "node:path";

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
    // AI 開發的驗收證據（docs/feedback-pipeline.md 第 7 節）：擁有者要求錄影時才錄，平常不錄。
    video: process.env.AI_EVIDENCE_VIDEO ? "on" : "off",
  },
  projects: [{ name: "手機", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: `npx next start -p ${E2E_PORT}`,
    port: E2E_PORT,
    reuseExistingServer: false,
    // 假 R2 的上傳與刪除（照片，里程碑三 T27）由 e2e/fake-r2.mjs 在伺服器端回應成功；
    // 回饋建立 GitHub issue 由 e2e/fake-github.mjs 回應。
    env: {
      ...serverEnv(),
      NODE_OPTIONS: `--import ${resolve("e2e/fake-r2.mjs")} --import ${resolve("e2e/fake-github.mjs")}`,
    },
    timeout: 60_000,
  },
});
