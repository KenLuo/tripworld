import { expect, type Page, test } from "@playwright/test";

// 里程碑一 T10 的驗收：加入五個條目後可勾選三個開始建立行程；條目排入行程後狀態自動變更。

const main = (page: Page) => page.getByRole("main");

test("願望清單：加入五個、勾選三個建立行程，排進某一天後狀態變成已排入", async ({ page }) => {
  await page.goto("/wishes");
  const places = ["佩納宮", "羅卡角", "雷加萊拉莊園", "貝倫塔", "萊羅書店"];
  for (const [index, place] of places.entries()) {
    await page.getByLabel("想去的地方").fill(`想去${place}`);
    // 標籤欄在連續加入時會保留（方便同一批加相同標籤），這裡只給第一個加標籤。
    await page.getByLabel("標籤").fill(index === 0 ? "城堡, 辛特拉" : "");
    await page.getByRole("button", { name: "加入清單" }).click();
    await expect(main(page).getByTestId("wish-title").filter({ hasText: place })).toBeVisible();
  }
  await expect(main(page).getByTestId("wish")).toHaveCount(5);
  // 測試環境沒有地圖服務金鑰：條目照樣建立，標示未驗證。
  await expect(main(page).getByTestId("wish-notice")).toContainText("尚未設定地圖服務");

  // 依標籤篩選
  await main(page).getByRole("button", { name: "#城堡" }).click();
  await expect(main(page).getByTestId("wish")).toHaveCount(1);
  await main(page).getByRole("button", { name: "#城堡" }).click();

  for (const place of ["佩納宮", "羅卡角", "雷加萊拉莊園"]) {
    await main(page).getByLabel(`勾選「${place}」`).check();
  }
  await expect(page.getByText("已勾選 3 個條目")).toBeVisible();
  await page.getByRole("link", { name: "用這些開始建立行程" }).click();

  await expect(page.getByTestId("chosen-wishes")).toContainText("帶入 3 個地方");
  await page.getByLabel("行程名稱").fill("辛特拉一日遊");
  await page.getByLabel("出發日期").fill("2027-02-09");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("辛特拉");
  await page.getByLabel("第 1 個城市的晚數").fill("2");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);

  await page.getByRole("link", { name: "每日行程" }).click();
  const tray = page.getByTestId("unscheduled");
  await expect(tray.getByRole("listitem")).toHaveCount(3);
  await tray.getByRole("listitem").filter({ hasText: "佩納宮" }).getByRole("button", { name: /排入/ }).click();
  await expect(tray.getByRole("listitem")).toHaveCount(2);

  await page.goto("/wishes");
  const pena = main(page).getByTestId("wish").filter({ hasText: "佩納宮" });
  await expect(pena.getByTestId("wish-status")).toHaveText("已排入行程");
  await expect(main(page).getByTestId("wish").filter({ hasText: "羅卡角" }).getByTestId("wish-status")).toHaveText("想去");
});
