import { type Browser, devices, expect, type Page } from "@playwright/test";

import { E2E_PORT, E2E_STORAGE } from "./env";

/**
 * 以台北時區的手機（測試伺服器與 Vercel 一樣是 UTC）直接打開頁面，伺服器繪製與瀏覽器接手必須一致：
 * 載入過程不得有 pageerror（例如 React #418 的 hydration 文字不一致）。
 * 時間的寫法若依執行環境的時區或語系資料（toLocaleString 在 Node 用細空格、Chromium 用一般空格），這裡會失敗。
 */
export async function expectCleanLoad(browser: Browser, path: string, check?: (page: Page) => Promise<void>) {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${E2E_PORT}`,
    storageState: E2E_STORAGE,
    timezoneId: "Asia/Taipei",
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await check?.(page);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}
