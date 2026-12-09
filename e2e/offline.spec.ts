import { expect, type Page, test } from "@playwright/test";

// 里程碑二 T18：離線。打開過一次「帶出門看」後，沒有網路也能重新打開、切換日期、看景點卡與訂位。

const view = (page: Page) => page.getByTestId("travel-view");

test("離線：看過一次的行程，沒有網路時重新打開仍能看每一天", async ({ page, context }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  await page.getByRole("link", { name: "帶出門看 →" }).click();
  await expect(page).toHaveURL(/\/view(\?|$)/);
  await expect(view(page).getByTestId("travel-day-tab")).toHaveCount(6);
  const viewUrl = page.url().replace(/\?.*$/, "");

  // 等 Service Worker 接手並把這一頁存好（第一次打開時還沒有接手，重新整理一次）。
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(view(page)).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open("tripworld-pages-v1")).keys()).length))
    .toBeGreaterThan(0);

  await context.setOffline(true);
  await page.goto(`${viewUrl}?day=2026-06-08`);
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/8（一）");
  await expect(page.getByTestId("travel-offline")).toContainText("目前沒有網路");

  // 切換日期、備案、訂位、景點卡都不需要網路
  await view(page).getByTestId("travel-alternate").getByText("備案：兔子島").click();
  await expect(view(page).getByText("大久野島（兔子島）")).toBeVisible();
  await view(page).getByTestId("travel-day-tab").first().click();
  await expect(view(page).getByTestId("travel-date")).toHaveText("6/4（四）");
  const flight = view(page).getByTestId("travel-item").filter({ hasText: "CI112" }).first();
  await expect(flight.getByTestId("travel-booking")).toContainText("中華航空 CI112");
  await view(page).getByTestId("travel-day-tab").nth(1).click();
  const withCard = view(page).getByTestId("travel-item").filter({ has: page.getByRole("button", { name: /的景點卡$/ }) }).first();
  await withCard.getByRole("button", { name: /的景點卡$/ }).click();
  await expect(withCard.getByTestId("place-card")).toBeVisible();

  // 沒存過的頁面：顯示沒有網路，並列出手機上存著的行程
  await page.goto("/wishes");
  await expect(page.getByRole("heading", { name: "目前沒有網路" })).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(view(page).getByTestId("travel-day-tab")).toHaveCount(6);

  // 恢復連線：提示消失
  await context.setOffline(false);
  await expect(page.getByTestId("travel-offline")).toHaveCount(0);
});
