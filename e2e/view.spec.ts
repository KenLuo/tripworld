import { expect, type Page, test } from "@playwright/test";

import { evidence } from "./evidence";

// 里程碑二 T17：手機閱覽頁。以廣島範例行程（手機尺寸）檢查日期切換、備案、訂位、景點卡。

const view = (page: Page) => page.getByTestId("travel-view");

test("手機閱覽頁：從行程頁「帶出門看」進入，切換日期、看備案、訂位與景點卡", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  await page.getByRole("link", { name: "帶出門看 →" }).click();
  await expect(page).toHaveURL(/\/view(\?|$)/);

  // 不在旅途中：從第一天開始，網址記住看的那一天。
  await expect(view(page).getByTestId("travel-day-tab")).toHaveCount(6);
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/4（四）");
  await expect(page).toHaveURL(/day=2026-06-04/);

  // 第一天的航班附訂位資訊（班次）
  const flight = view(page).getByTestId("travel-item").filter({ hasText: "CI112" }).first();
  await expect(flight.getByTestId("travel-booking")).toContainText("中華航空 CI112");

  // 6/8 有兔子島備案，展開看說明
  await view(page).getByTestId("travel-day-tab").nth(4).click();
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/8（一）");
  const alternate = view(page).getByTestId("travel-alternate");
  await alternate.getByText("備案：兔子島").click();
  await expect(alternate.getByText("大久野島（兔子島）")).toBeVisible();

  // 景點卡在項目下方展開
  await view(page).getByTestId("travel-day-tab").nth(1).click();
  const withCard = view(page).getByTestId("travel-item").filter({ has: page.getByRole("button", { name: /的景點卡$/ }) }).first();
  await withCard.getByRole("button", { name: /的景點卡$/ }).click();
  await expect(withCard.getByTestId("place-card")).toBeVisible();
  await expect(withCard.getByRole("button", { name: /^收起/ })).toBeVisible();

  // 重新整理後回到同一天；成員可以回到規劃畫面
  await page.reload();
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/5（五）");

  // #111：「回到規劃」與「旅途回顧」各有小圖示，擺在同一排
  const links = view(page).getByTestId("travel-header-links");
  const back = links.getByRole("link", { name: "回到規劃" });
  const journal = links.getByRole("link", { name: "旅途回顧" });
  await expect(back.locator("svg")).toHaveCount(1);
  await expect(journal.locator("svg")).toHaveCount(1);
  const backBox = await back.boundingBox();
  const journalBox = await journal.boundingBox();
  expect(backBox && journalBox).toBeTruthy();
  expect(Math.abs(backBox!.y - journalBox!.y)).toBeLessThan(4);
  expect(journalBox!.x).toBeGreaterThan(backBox!.x + backBox!.width);
  await evidence(page, "手機閱覽頁：「回到規劃」與「旅途回顧」加上小圖示，擺在同一排");

  await view(page).getByRole("link", { name: "回到規劃" }).click();
  await expect(page).toHaveURL(/\/days\?day=2026-06-05/);
});

test("手機閱覽頁：直接打開某一天，伺服器繪製與瀏覽器接手一致（沒有 hydration 錯誤）", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/trips/${tripId}/view?day=2026-06-06`);
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/6（六）");
  // 時間以行程時區、固定格式顯示（不依各環境的語系資料）
  await expect(view(page).getByTestId("travel-updated")).toHaveText(/^資料更新於 \d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2}（當地時間）$/);
  await page.waitForLoadState("networkidle");
  expect(errors).toEqual([]);
});

test("手機閱覽頁：旅途中進入就是今天，網址上留著上次看的日子也一樣", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  // 手機的時間設在旅途中的 6/7（日本中午）
  await page.clock.setFixedTime(new Date("2026-06-07T03:00:00Z"));

  // 從行程頁進入：直接是今天
  await page.goto(`/trips/${tripId}/view`);
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/7（日）");
  await expect(view(page).getByTestId("travel-day").getByText("今天", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/day=2026-06-07/);
  await evidence(page, "手機閱覽頁：旅途中進入直接顯示今天（6/7）");

  // 網址還留著上次看的日子（重新整理、手機重開分頁），進來仍是今天
  await page.goto(`/trips/${tripId}/view?day=2026-06-04`);
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/7（日）");
  await expect(page).toHaveURL(/day=2026-06-07/);

  // 旅途中仍可切換到其他日子
  await view(page).getByTestId("travel-day-tab").first().click();
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/4（四）");
  await evidence(page, "手機閱覽頁：旅途中仍可點選其他日子");
});

test("手機閱覽頁：當天的地點依序串成 Google 地圖路線", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  await page.goto(`/trips/${tripId}/view?day=2026-06-05`);
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/5（五）");
  const route = view(page).getByTestId("travel-day").getByTestId("travel-route").first();
  await expect(route).toBeVisible();
  await expect(route).toHaveText(/地圖看路線（\d+ 站）/);
  await expect(route).toHaveAttribute("target", "_blank");

  // 起點、中途點、終點的數量與按鈕上的地點數一致
  const href = new URL((await route.getAttribute("href"))!);
  expect(href.origin + href.pathname).toBe("https://www.google.com/maps/dir/");
  const count = Number((await route.textContent())!.match(/（(\d+) 站）/)![1]);
  const waypoints = href.searchParams.get("waypoints")?.split("|") ?? [];
  expect(href.searchParams.get("origin")).toBeTruthy();
  expect(href.searchParams.get("destination")).toBeTruthy();
  expect(waypoints.length + 2).toBe(count);

  // 看路線與大眾運輸在同一行
  const legs = view(page).getByTestId("travel-day").getByTestId("travel-transit-legs").first();
  const summary = legs.locator("summary");
  await expect(summary).toHaveText(/大眾運輸/);
  const routeBox = (await route.boundingBox())!;
  const summaryBox = (await summary.boundingBox())!;
  expect(Math.abs(routeBox.y - summaryBox.y)).toBeLessThan(4);
  expect(summaryBox.x).toBeGreaterThan(routeBox.x + routeBox.width);
  await evidence(page, "手機閱覽頁：「地圖看路線」與「大眾運輸」放在同一行");

  // 大眾運輸是下拉選單，逐段列出（Google 地圖的多站路線不支援大眾運輸）
  await summary.click();
  await expect(legs).toContainText(`分段搭大眾運輸（${count - 1} 段）`);
  const legLinks = legs.getByTestId("travel-transit-leg");
  await expect(legLinks).toHaveCount(count - 1);
  await expect(legLinks.first()).toHaveAttribute("target", "_blank");
  const first = new URL((await legLinks.first().getAttribute("href"))!);
  expect(first.searchParams.get("travelmode")).toBe("transit");
  expect(first.searchParams.get("origin")).toBe(href.searchParams.get("origin"));
  expect(first.searchParams.has("waypoints")).toBe(false);
  const last = new URL((await legLinks.last().getAttribute("href"))!);
  expect(last.searchParams.get("destination")).toBe(href.searchParams.get("destination"));
  await evidence(page, "手機閱覽頁：展開「大眾運輸」下拉選單，每段直接以大眾運輸開啟 Google 地圖");
});
