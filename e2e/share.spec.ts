import { expect, test } from "@playwright/test";
import { Pool } from "pg";

import { e2eDatabaseUrl } from "./env";
import { expectCleanLoad } from "./hydration";

// 里程碑二 T19：密碼分享。擁有者建立連結，沒有帳號的訪客輸入密碼後唯讀；輸錯有次數限制；停用後失效。

test("密碼分享：擁有者建立連結，訪客輸入密碼後看得到行程但看不到訂位代號，停用後失效", async ({ page, browser }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  // 擁有者建立分享連結（預設全部隱藏）
  await page.goto(`/trips/${tripId}`);
  const panel = page.getByTestId("share-links");
  await panel.getByLabel("連結名稱").fill("給爸媽");
  await panel.getByLabel("分享密碼").fill("hiroshima-2026");
  await panel.getByRole("button", { name: "建立分享連結" }).click();
  const url = await panel.getByTestId("share-created-url").textContent();
  expect(url).toMatch(/\/s\/[A-Za-z0-9_-]{22}$/);
  await expect(panel.getByTestId("share-link").filter({ hasText: "給爸媽" })).toContainText("使用中");

  // 沒有登入的訪客
  const guestContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await guestContext.newPage();
  await guest.goto(url!);
  await expect(guest.getByRole("heading", { name: "有人分享了一趟行程給你" })).toBeVisible();
  await guest.getByLabel("分享密碼").fill("wrong-password");
  await guest.getByRole("button", { name: "查看行程" }).click();
  await expect(guest.getByText("密碼不正確，還可以再試 4 次")).toBeVisible();
  await guest.getByLabel("分享密碼").fill("hiroshima-2026");
  await guest.getByRole("button", { name: "查看行程" }).click();

  const view = guest.getByTestId("travel-view");
  await expect(view.getByTestId("travel-day-tab")).toHaveCount(6);
  const flight = view.getByTestId("travel-item").filter({ hasText: "CI112" }).first();
  await expect(flight.getByTestId("travel-booking")).toContainText("中華航空 CI112");
  await expect(view.getByRole("link", { name: "回到規劃" })).toHaveCount(0);
  // 訪客不能記錄（里程碑三 T26）
  await expect(view.getByRole("group", { name: "打卡" })).toHaveCount(0);
  await expect(view.getByTestId("add-unplanned")).toHaveCount(0);
  await expect(guest.getByText(/訂位代號/)).toHaveCount(0);

  // 重新整理仍是訪客（憑證在 Cookie）；伺服器繪製與瀏覽器接手一致，沒有 hydration 錯誤
  const errors: string[] = [];
  guest.on("pageerror", (error) => errors.push(error.message));
  await guest.reload();
  await expect(view.getByTestId("travel-day-tab")).toHaveCount(6);
  await guest.waitForLoadState("networkidle");
  expect(errors).toEqual([]);

  // 擁有者停用後，訪客立即看不到
  await panel.getByTestId("share-link").filter({ hasText: "給爸媽" }).getByRole("button", { name: "停用" }).click();
  await expect(panel.getByTestId("share-link").filter({ hasText: "給爸媽" })).toContainText("已停用");
  await guest.reload();
  await expect(guest.getByTestId("share-unavailable")).toContainText("不存在或已停用");
  await guestContext.close();

  // 輸錯太多次的暫停時間以台灣時間顯示（與訪客端一致）：伺服器（UTC）與手機（台北）繪製一致，沒有 hydration 錯誤
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  try {
    await pool.query("update share_link set locked_until = now() + interval '15 minutes' where trip_id = $1", [tripId]);
  } finally {
    await pool.end();
  }
  await expectCleanLoad(browser, `/trips/${tripId}`, async (trip) => {
    await expect(trip.getByTestId("share-link").filter({ hasText: "給爸媽" })).toContainText(/暫停到 \d{2}:\d{2}（台灣時間）/);
  });
});
