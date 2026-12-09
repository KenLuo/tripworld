import { expect, type Page, test } from "@playwright/test";

import { E2E_CRON_SECRET } from "./env";

// 里程碑一 T8 的驗收：在手機寬度建立一趟兩個城市段的行程，
// 調整晚數後日期立即更新，並可調配晚數、拖曳排序。

const segments = (page: Page) => page.getByTestId("segment");
/** 等畫面上的變更寫入伺服器（「儲存中…」消失）。 */
const saved = (page: Page) => expect(page.getByTestId("save-status")).toHaveText("");
const segment = (page: Page, city: string) => segments(page).filter({ hasText: city });

test("建立兩個城市段的行程，調整晚數後日期立即更新", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("葡萄牙之旅");
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("5");
  await page.getByRole("button", { name: "加一個城市" }).click();
  await page.getByLabel("第 2 個城市", { exact: true }).fill("波多");
  await page.getByLabel("第 2 個城市的晚數").fill("4");
  await expect(page.getByTestId("preview-summary")).toHaveText("共 9 晚，2/3（三） 出發，2/12（五） 回程，2/12（五） 回到家");
  await expect(page.getByTestId("timezone")).toContainText("Europe/Lisbon");
  await page.getByRole("button", { name: "建立行程" }).click();

  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "葡萄牙之旅" })).toBeVisible();
  await expect(page.getByTestId("segment-city")).toHaveText(["里斯本", "波多"]);
  await expect(segment(page, "里斯本").getByTestId("segment-dates")).toHaveText("2/3（三） – 2/8（一）");
  await expect(segment(page, "波多").getByTestId("segment-dates")).toHaveText("2/8（一） – 2/12（五）");

  // 里斯本多一晚：後面的波多立即順延一天，總晚數 +1。
  await page.getByRole("button", { name: "「里斯本」多一晚" }).click();
  await expect(segment(page, "里斯本").getByTestId("segment-nights")).toHaveText("6 晚");
  await expect(segment(page, "波多").getByTestId("segment-dates")).toHaveText("2/9（二） – 2/13（六）");
  await expect(page.getByTestId("trip-summary")).toContainText("共 10 晚");

  // 重新整理後仍是伺服器上的結果。
  await saved(page);
  await page.reload();
  await expect(segment(page, "里斯本").getByTestId("segment-nights")).toHaveText("6 晚");
  await expect(segment(page, "波多").getByTestId("segment-dates")).toHaveText("2/9（二） – 2/13（六）");

  // 總天數不變，從波多調一晚給里斯本：回程日不變。
  await page.getByLabel("調出晚數的城市").selectOption({ label: "波多（4 晚）" });
  await page.getByLabel("增加晚數的城市").selectOption({ label: "里斯本（6 晚）" });
  await page.getByRole("button", { name: "調配" }).click();
  await expect(segment(page, "里斯本").getByTestId("segment-nights")).toHaveText("7 晚");
  await expect(segment(page, "波多").getByTestId("segment-nights")).toHaveText("3 晚");
  await expect(segment(page, "波多").getByTestId("segment-dates")).toHaveText("2/10（三） – 2/13（六）");
  await expect(page.getByTestId("trip-summary")).toContainText("共 10 晚");
  await saved(page);

  // 拖曳波多到最前面（先捲回城市清單，座標才會在畫面內）。
  await segment(page, "里斯本").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 0));
  const handle = page.getByRole("button", { name: "拖曳調整「波多」的順序" });
  const target = segment(page, "里斯本");
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // 拖到里斯本卡片的上方，讓波多排到第一個。
  await page.mouse.move(from.x + from.width / 2, from.y - 10, { steps: 5 });
  await page.mouse.move(from.x + from.width / 2, Math.max(to.y - 20, 5), { steps: 20 });
  await page.mouse.up();
  await expect(page.getByTestId("segment-city")).toHaveText(["波多", "里斯本"]);
  await saved(page);
  await page.reload();
  await expect(page.getByTestId("segment-city")).toHaveText(["波多", "里斯本"]);
  await expect(segment(page, "波多").getByTestId("segment-dates")).toHaveText("2/3（三） – 2/6（六）");

  // 行程出現在列表上。
  await page.goto("/trips");
  await expect(page.getByRole("link", { name: /葡萄牙之旅/ })).toContainText("波多 → 里斯本");
});

test("未登入時看不到行程列表", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/trips");
  await expect(page).toHaveURL(/\/login$/);
  await context.close();
});

test("清除逾期座標的排程端點需要密鑰", async ({ request }) => {
  expect((await request.get("/api/cron/purge-geo")).status()).toBe(401);
  expect((await request.get("/api/cron/purge-geo", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
  const ok = await request.get("/api/cron/purge-geo", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ ok: true, cleared: 0 });
});

test("更新天氣的排程端點需要密鑰", async ({ request }) => {
  // 只檢查拒絕的情況：帶正確密鑰會真的呼叫天氣服務（取得與上限以替身在 src/weather/service.test.ts 測試）。
  expect((await request.get("/api/cron/weather")).status()).toBe(401);
  expect((await request.get("/api/cron/weather", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
});

test("在行程列表刪除行程：先確認，可取消，刪除後從列表消失", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("要刪掉的行程");
  await page.getByLabel("出發日期").fill("2027-05-01");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("2");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);

  await page.goto("/trips");
  const main = page.locator("main").filter({ hasText: "我的行程" }).last();
  const card = main.getByRole("listitem").filter({ hasText: "要刪掉的行程" });
  await expect(card).toHaveCount(1);

  // 先取消一次：行程仍在。
  await card.getByRole("button", { name: "刪除「要刪掉的行程」" }).click();
  await card.getByRole("button", { name: "取消" }).click();
  await expect(card.getByRole("link", { name: /要刪掉的行程/ })).toBeVisible();

  await card.getByRole("button", { name: "刪除「要刪掉的行程」" }).click();
  await card.getByRole("button", { name: "確定刪除" }).click();
  await expect(main.getByRole("listitem").filter({ hasText: "要刪掉的行程" })).toHaveCount(0);
  await page.reload();
  await expect(page.locator("main").last().getByText("要刪掉的行程")).toHaveCount(0);
});
