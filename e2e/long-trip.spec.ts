import { expect, type Page, test } from "@playwright/test";

import { shortDate } from "@/app/trips/format";

import { evidence } from "./evidence";
import { loadLongTrip } from "./long-trip";

// 里程碑二 T22：長行程的瀏覽。以驗收旅行的規模（26 天、6 個城市段、130 個項目、60 張景點卡）在手機尺寸檢查：
// 任一天都能在三次點擊內到達（實際是兩次：點城市、點日期，日期點之前就在畫面內），景點總覽可依城市篩選。

const CITIES = [
  ["里斯本", 6],
  ["辛特拉", 2],
  ["波多", 6],
  ["科英布拉", 3],
  ["艾芙拉", 3],
  ["拉各斯", 6],
] as const;

/** 每一天的日期與所在城市。 */
const DAYS = CITIES.flatMap(([city, count]) => Array.from({ length: count }, () => city)).map((city, index) => {
  const date = new Date(Date.UTC(2027, 1, 4 + index)).toISOString().slice(0, 10);
  return { city, date, label: shortDate(date) };
});

let tripId: string;
test.beforeAll(async () => {
  tripId = await loadLongTrip();
});

async function reach(
  page: Page,
  scope: ReturnType<Page["getByTestId"]>,
  tabId: string,
  dateId: string,
  day: (typeof DAYS)[number],
  { swipe = false } = {},
) {
  // 城市全部顯示在畫面內，不需捲動
  const city = scope.getByTestId("city-jump").filter({ hasText: day.city });
  await expect(city).toBeInViewport();
  await city.click();
  await expect(city).toHaveAttribute("aria-current", "true");
  const tab = scope.getByTestId(tabId).filter({ hasText: day.label });
  // 每日畫面的日期列左右滑動（#100），城市的後幾天可能要滑一下才看得到
  if (swipe) await tab.scrollIntoViewIfNeeded();
  await expect(tab).toBeInViewport();
  await tab.click();
  await expect(scope.getByTestId(dateId)).toHaveText(day.label);
}

test("長行程的閱覽頁：26 天每一天都是點城市、點日期兩下就到", async ({ page }) => {
  expect(DAYS).toHaveLength(26);
  await page.goto(`/trips/${tripId}/view?day=2027-02-26`);
  const view = page.getByTestId("travel-view");
  await expect(view.getByTestId("city-jump").filter({ hasText: "拉各斯" })).toHaveAttribute("aria-current", "true");
  await expect(view.getByTestId("city-jump")).toHaveCount(6);
  // 一次只列一個城市的日子
  await expect(view.getByTestId("travel-day-tab")).toHaveCount(6);
  for (const day of [...DAYS].reverse()) {
    await reach(page, view, "travel-day-tab", "travel-date", day);
  }
  await expect(page).toHaveURL(/day=2027-02-04/);
});

test("長行程的每日畫面：後段的日子兩下就到；景點總覽可依城市篩選", async ({ page }) => {
  await page.goto(`/trips/${tripId}/days`);
  const main = page.getByRole("main");
  await expect(main.getByTestId("day-date")).toBeVisible();
  for (const index of [25, 17, 9, 14]) {
    await reach(page, main, "day-tab", "day-date", DAYS[index], { swipe: true });
  }

  // #100：日期列不換行，一個城市 6 天排成一列左右滑動
  await main.getByTestId("city-jump").filter({ hasText: "里斯本" }).click();
  const tabs = main.getByTestId("day-tab").filter({ visible: true });
  await expect(tabs).toHaveCount(6);
  const tops = await tabs.evaluateAll((list) => list.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const list = main.getByTestId("day-tabs");
  expect(await list.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await evidence(page, "每日畫面：長行程的日期排成一列，左右滑動");
  await list.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(tabs.last()).toBeInViewport();
  await evidence(page, "每日畫面：日期列滑到最右邊");

  await page.goto(`/trips/${tripId}/places`);
  const cards = page.getByRole("main").getByTestId("place-card");
  await expect(cards).toHaveCount(60);
  await page.getByRole("main").getByTestId("place-city-filter").filter({ hasText: "波多" }).click();
  await expect(cards).toHaveCount(10);
  for (const name of await cards.evaluateAll((list) => list.map((el) => el.getAttribute("aria-label")))) {
    expect(name).toMatch(/^波多景點/);
  }
  await page.getByRole("main").getByTestId("place-city-filter").filter({ hasText: "所有城市" }).click();
  await expect(cards).toHaveCount(60);
});
