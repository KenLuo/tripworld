import { expect, test } from "@playwright/test";

// T11 景點卡與 T15 住宿建議（畫面部分）：手動寫景點卡、資料取得日期；沒有設定 AI 時說明原因。

test("景點頁：從每日項目寫景點卡，門票與時間附取得日期；沒有 AI 時說明原因", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("景點卡測試");
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("3");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);

  await page.getByRole("link", { name: "每日行程" }).click();
  const day = page.getByRole("region", { name: "當日行程" });
  await day.getByRole("button", { name: "上午" }).click();
  await day.getByLabel("項目名稱").fill("貝倫塔");
  await day.getByLabel("地點").fill("貝倫塔");
  await day.getByRole("button", { name: "新增", exact: true }).click();
  await expect(day.getByTestId("item-title").filter({ hasText: "貝倫塔" })).toBeVisible();

  // 從項目卡片連到景點卡
  await day.getByRole("link", { name: "景點卡" }).click();
  await expect(page).toHaveURL(/\/places#place-/);
  const card = page.getByRole("article", { name: "貝倫塔" });
  await expect(card).toContainText("還沒有景點卡");
  await card.getByRole("button", { name: "編輯「貝倫塔」的景點卡" }).click();
  await card.getByLabel("一句話簡介").fill("大航海時代的河口堡壘");
  await card.getByRole("checkbox", { name: "必訪" }).check();
  await card.getByLabel("門票").fill("成人 €8");
  await card.getByLabel("開放時間").fill("10:00–18:30，週一休");
  await card.getByRole("button", { name: "儲存" }).click();
  await expect(card).toContainText("大航海時代的河口堡壘");
  await expect(card).toContainText("必訪");
  await expect(card.getByTestId("info-fetched-at")).toContainText("自己填寫");

  // 篩選
  await page.getByRole("radio", { name: "還沒有" }).click();
  await expect(page.getByRole("article", { name: "貝倫塔" })).toHaveCount(0);
  await page.getByRole("radio", { name: "全部" }).click();

  // 住宿建議：沒有設定 AI 時說明原因
  const lodging = page.getByRole("article", { name: "里斯本的住宿" });
  await expect(lodging).toContainText("還沒有住宿建議");
  await lodging.getByRole("button", { name: "請 AI 建議住宿" }).click();
  await lodging.getByRole("button", { name: "請 AI 建議" }).click();
  await expect(lodging.getByRole("alert")).toContainText("尚未設定 AI 服務");
});
