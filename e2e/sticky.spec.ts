import { expect, type Locator, type Page, test } from "@playwright/test";

import { loadLongTrip } from "./long-trip";

// #122：往下捲動時頂端選單固定在頂端。行程頁的分頁列固定在頂端列下方，
// 每日畫面的日期列再排在分頁列下方，三者不重疊；手機閱覽頁的頂端列與日期列也固定。

let tripId: string;
test.beforeAll(async () => {
  tripId = await loadLongTrip();
});

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("元素不在畫面上");
  return b;
}

async function scrollDown(page: Page) {
  await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 800);
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.waitForFunction(() => window.scrollY > 600);
}

test("每日畫面捲動後，頂端列、分頁列、日期列依序固定，互不重疊", async ({ page }) => {
  await page.goto(`/trips/${tripId}/days`);
  const main = page.locator("main").last();
  const header = page.locator("body > header");
  const tabs = main.getByRole("navigation", { name: "行程分頁" });
  const dates = main.getByRole("navigation", { name: "選擇日期" });
  await expect(dates).toBeVisible();
  await scrollDown(page);

  const h = await box(header);
  const t = await box(tabs);
  const d = await box(dates);
  expect(h.y).toBe(0);
  expect(t.y).toBeGreaterThanOrEqual(h.y + h.height - 1);
  expect(t.y).toBeLessThan(h.y + h.height + 2);
  expect(d.y).toBeGreaterThanOrEqual(t.y + t.height - 1);
  expect(d.y).toBeLessThan(t.y + t.height + 4);
});

test("景點與住宿捲動後分頁列仍在頂端列下方，可直接切換分頁", async ({ page }) => {
  await page.goto(`/trips/${tripId}/places`);
  const main = page.locator("main").last();
  const tabs = main.getByRole("navigation", { name: "行程分頁" });
  await scrollDown(page);
  const t = await box(tabs);
  expect(t.y).toBeGreaterThan(50);
  expect(t.y).toBeLessThan(60);
  await tabs.getByRole("link", { name: "每日行程" }).click();
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/days`));
});

test("手機閱覽頁捲動後頂端列與日期列固定", async ({ page }) => {
  await page.goto(`/trips/${tripId}/view`);
  const header = page.locator("body > header");
  const dates = page.locator("main").last().getByRole("navigation", { name: "選擇日期" });
  await expect(dates).toBeVisible();
  await scrollDown(page);
  const h = await box(header);
  const d = await box(dates);
  expect(h.y).toBe(0);
  expect(d.y).toBeGreaterThanOrEqual(h.y + h.height - 1);
  expect(d.y).toBeLessThan(h.y + h.height + 2);
});
