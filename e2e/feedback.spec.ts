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
  // 打開時預設選「改善建議」（#78）。
  await expect(dialog.getByRole("radio", { name: "改善建議" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "錯誤" })).not.toBeChecked();
  await evidence(page, "回饋視窗：打開時預設選「改善建議」");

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

  // 再打開一次：上次選過「錯誤」，仍回到預設的「改善建議」（#78）。
  await header.getByRole("button", { name: "回饋" }).click();
  await expect(dialog.getByRole("radio", { name: "改善建議" })).toBeChecked();
  await dialog.getByRole("button", { name: "關閉回饋" }).click();
  await expect(dialog).toBeHidden();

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

// iPhone 的鍵盤彈出時不縮小版面，只縮小看得到的範圍（visualViewport），回饋視窗要跟著往上推（#70）。
// 測試用的瀏覽器沒有螢幕鍵盤，以假的 visualViewport 模擬，並在畫面下方畫出鍵盤的位置。
test("回饋：iPhone 鍵盤彈出時視窗往上推，送出按鈕不被擋住", async ({ page }) => {
  await page.goto("/trips");
  const innerHeight = await page.evaluate(() => window.innerHeight);
  const keyboardHeight = 340;
  await page.evaluate(() => {
    const fake = Object.assign(new EventTarget(), {
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
      width: window.innerWidth,
      height: window.innerHeight,
    });
    Object.defineProperty(window, "visualViewport", { configurable: true, get: () => fake });
    (window as unknown as { __fakeViewport: typeof fake }).__fakeViewport = fake;
  });

  await page.locator("header").getByRole("button", { name: "回饋" }).click();
  const dialog = page.getByTestId("feedback-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox").click();

  // 鍵盤彈出：看得到的範圍只剩上半部，畫面下方是鍵盤。
  await page.evaluate((height) => {
    const fake = (window as unknown as { __fakeViewport: EventTarget & { height: number } }).__fakeViewport;
    fake.height = window.innerHeight - height;
    fake.dispatchEvent(new Event("resize"));
    const keyboard = document.createElement("div");
    keyboard.id = "fake-keyboard";
    keyboard.textContent ="（模擬 iPhone 鍵盤）";
    keyboard.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${height}px;z-index:9999;pointer-events:none;background:#9ca3af;color:#111;display:flex;align-items:center;justify-content:center;font-size:18px;`;
    document.body.appendChild(keyboard);
  }, keyboardHeight);

  const visibleBottom = innerHeight - keyboardHeight;
  const submit = dialog.getByRole("button", { name: "送出" });
  await expect
    .poll(async () => {
      const rect = await dialog.boundingBox();
      return rect ? Math.round(rect.y + rect.height) : Infinity;
    })
    .toBeLessThanOrEqual(visibleBottom);
  const submitBox = await submit.boundingBox();
  expect(submitBox).not.toBeNull();
  expect(submitBox!.y + submitBox!.height).toBeLessThanOrEqual(visibleBottom);
  const closeBox = await dialog.getByRole("button", { name: "關閉回饋" }).boundingBox();
  expect(closeBox!.y).toBeGreaterThanOrEqual(0);
  await dialog.getByRole("textbox").fill("鍵盤彈出時也看得到送出按鈕");
  await expect(submit).toBeEnabled();
  await evidence(page, "回饋視窗：iPhone 鍵盤彈出時視窗推到鍵盤上方，送出與關閉按鈕都看得到");

  // 鍵盤收起：視窗回到畫面底部。
  await page.evaluate(() => {
    const fake = (window as unknown as { __fakeViewport: EventTarget & { height: number } }).__fakeViewport;
    fake.height = window.innerHeight;
    fake.dispatchEvent(new Event("resize"));
    document.getElementById("fake-keyboard")?.remove();
  });
  await expect
    .poll(async () => {
      const rect = await dialog.boundingBox();
      return rect ? Math.round(rect.y + rect.height) : 0;
    })
    .toBe(innerHeight);
  await evidence(page, "回饋視窗：鍵盤收起後回到畫面底部");
});
