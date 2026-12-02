import { expect, test } from "@playwright/test";

// 一鍵排每日行程（T14 延伸）的畫面流程。測試環境沒有 AI 金鑰，第一段會失敗：
// 確認失敗原因顯示、批次停下並詢問是否繼續，以及「結束這次」。

test("一鍵排每日行程：預估次數、失敗時停下並詢問、結束這次", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("一鍵排行程測試");
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("3");
  await page.getByRole("button", { name: "加一個城市" }).click();
  await page.getByLabel("第 2 個城市", { exact: true }).fill("波多");
  await page.getByLabel("第 2 個城市的晚數").fill("2");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);

  await page.getByRole("link", { name: "一鍵排整趟行程 →" }).click();
  await expect(page).toHaveURL(/\/proposals$/);
  const panel = page.getByTestId("daily-batch");
  await panel.getByRole("button", { name: "開始" }).click();
  await expect(panel.getByTestId("daily-batch-estimate")).toContainText("會依序排 2 段（共 6 天），約用 2 次 AI");
  await panel.getByRole("button", { name: "排 2 段" }).click();

  await expect(panel.getByRole("alert")).toContainText("尚未設定 AI 服務");
  await expect(panel.getByTestId("daily-batch-segment")).toHaveCount(2);
  await expect(panel.getByTestId("daily-batch-segment").first()).toContainText("失敗");
  await expect(panel.getByTestId("daily-batch-segment").last()).toContainText("待排");
  await expect(panel.getByTestId("daily-batch-continue")).toContainText("還有 2 段沒有排，要繼續嗎？");

  await panel.getByRole("button", { name: "結束這次" }).click();
  await expect(panel.getByTestId("daily-batch-continue")).toHaveCount(0);
  await expect(panel.getByTestId("daily-batch-segment")).toHaveText([/略過/, /略過/]);
  await expect(panel.getByRole("button", { name: "再排一次整趟" })).toBeVisible();
});
