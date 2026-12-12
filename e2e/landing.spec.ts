import { expect, type Page, test } from "@playwright/test";

import { evidence } from "./evidence";

// issue #120：登入後回到首頁時，今天正在旅途中就直接開那趟行程的閱覽頁；沒有就到行程列表。

/** 里斯本當地的日期（YYYY-MM-DD），往前推 days 天。伺服器以行程時區判斷「今天」。 */
function lisbonDate(days: number): string {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(date);
}

async function createTrip(page: Page, title: string, startDate: string) {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill(title);
  await page.getByLabel("出發日期").fill(startDate);
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("3");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

test("登入後今天有旅途中的行程就直接開閱覽頁，沒有就到行程列表", async ({ page }) => {
  // 沒有旅途中的行程：首頁轉到行程列表
  await createTrip(page, "首頁：還沒出發", "2031-06-01");
  await page.goto("/");
  await expect(page).toHaveURL(/\/trips$/);

  // 昨天出發、住三晚的行程：今天在旅途中
  const tripId = await createTrip(page, "首頁：旅途中", lisbonDate(-1));
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/view`));
  const view = page.getByTestId("travel-view");
  await expect(view.getByTestId("travel-day").getByText("今天", { exact: true })).toBeVisible();
  await evidence(page, "登入後：今天在旅途中，直接開這趟行程的閱覽頁並停在今天");

  // 刪掉旅途中的行程，避免影響其他測試；之後首頁又回到行程列表
  await page.goto("/trips");
  await page.getByRole("button", { name: "刪除「首頁：旅途中」" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "確定刪除" }).click();
  await expect(page.locator("main").getByRole("link", { name: /首頁：旅途中/ })).toHaveCount(0);
  await page.goto("/");
  await expect(page).toHaveURL(/\/trips$/);
  await evidence(page, "登入後：今天沒有旅途中的行程，照舊到行程列表");
});
