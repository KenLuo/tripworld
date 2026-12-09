import { expect, type Page, test } from "@playwright/test";

import { evidence } from "./evidence";

// issue #51：行程列表依出發日由近到遠排列。
// 還沒出發的行程越快出發越前面，已結束的行程排在後面（最近去的在前）。

async function createTrip(page: Page, title: string, startDate: string) {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill(title);
  await page.getByLabel("出發日期").fill(startDate);
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("3");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
}

test("行程列表依出發日由近到遠排列，已結束的行程在後", async ({ page }) => {
  // 出發日選離今天夠遠的日子，測試結果不會因為日期經過而改變。
  // 建立順序刻意打亂，避免剛好依建立時間排出正確結果。
  await createTrip(page, "排序：近期去過", "2025-10-01");
  await createTrip(page, "排序：較晚出發", "2031-04-01");
  await createTrip(page, "排序：較早去過", "2024-12-20");
  await createTrip(page, "排序：較早出發", "2030-01-15");

  await page.goto("/trips");
  const cards = page.locator("main").getByRole("link", { name: /排序：/ });
  await expect(cards).toHaveCount(4);
  const texts = await cards.evaluateAll((links) => links.map((a) => a.textContent ?? ""));
  const names = texts.map((text) => text.match(/排序：(近期去過|較晚出發|較早去過|較早出發)/)?.[0]);
  expect(names).toEqual(["排序：較早出發", "排序：較晚出發", "排序：近期去過", "排序：較早去過"]);

  await page.getByRole("link", { name: /排序：較早出發/ }).scrollIntoViewIfNeeded();
  await evidence(page, "行程列表：還沒出發的行程依出發日由近到遠排在前面");
  await page.getByRole("link", { name: /排序：較早去過/ }).scrollIntoViewIfNeeded();
  await evidence(page, "行程列表：已結束的行程排在後面，最近去的在前");
});
