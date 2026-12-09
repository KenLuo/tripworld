import { expect, test } from "@playwright/test";

import { E2E_FAMILY_STORAGE } from "./env";
import { evidence } from "./evidence";

// 畫面上的回饋（docs/feedback-pipeline.md）：系統擁有者從頂端列送出回饋，建立 GitHub issue；
// 家人看不到回饋按鈕，直接呼叫端點也被拒絕。

test("回饋：擁有者送出後建立 issue；家人看不到也不能送", async ({ page, browser }) => {
  await page.goto("/trips");
  const header = page.locator("header");
  await header.getByRole("button", { name: "回饋" }).click();
  const dialog = page.getByTestId("feedback-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("目前頁面（/trips）");
  await expect(dialog.getByRole("button", { name: "送出" })).toBeDisabled();

  // 手機上描述框字級至少 16px，iPhone Safari 點進去不會自動放大畫面（#52）。
  const textbox = dialog.getByRole("textbox");
  await textbox.click();
  const fontSize = await textbox.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);
  await expect(dialog.getByRole("button", { name: "送出" })).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "關閉回饋" })).toBeInViewport();
  await evidence(page, "回饋視窗：點進描述框，字級 16px 不會被放大，送出與關閉按鈕都在畫面內");

  // 沒能建立 issue（假 GitHub 只接受改善建議，其他類型回應 422）：顯示錯誤，視窗不自動關閉，內容保留。
  await dialog.getByText("錯誤", { exact: true }).click();
  await dialog.getByRole("textbox").fill("行程列表希望可以依出發日排序");
  await dialog.getByRole("button", { name: "送出" }).click();
  await expect(dialog.getByRole("alert")).toContainText("回饋送出失敗");
  await page.waitForTimeout(1500);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveValue("行程列表希望可以依出發日排序");
  await evidence(page, "回饋視窗：沒能建立 issue 時顯示錯誤，視窗不自動關閉");

  // 成功建立 issue：顯示結果，1 秒後自動關閉。
  await dialog.getByText("改善建議").click();
  await dialog.getByRole("button", { name: "送出" }).click();
  await expect(dialog.getByRole("status")).toContainText("已送出，建立了 #7");
  await evidence(page, "回饋視窗：成功建立 issue，顯示結果（1 秒後自動關閉）");
  await expect(dialog).toBeHidden({ timeout: 3000 });
  await evidence(page, "回饋視窗：成功後自動關閉，回到原頁面");

  const familyContext = await browser.newContext({ storageState: E2E_FAMILY_STORAGE });
  const family = await familyContext.newPage();
  await family.goto("/trips");
  await expect(family.locator("header").getByRole("button", { name: "登出" })).toBeVisible();
  await expect(family.locator("header").getByRole("button", { name: "回饋" })).toHaveCount(0);
  const response = await family.request.post("/api/feedback", {
    data: { type: "bug", description: "x", path: "/", viewport: { width: 1, height: 1 } },
  });
  expect(response.status()).toBe(403);
  await familyContext.close();
});
