import { expect, type Page, test } from "@playwright/test";

// 里程碑二 T21：行程資訊頁。廣島範例行程的三個區塊完整顯示；可新增、修改、排序、刪除；閱覽頁看得到。

const tips = (page: Page) => page.getByTestId("tips");
const titles = (page: Page) => tips(page).getByTestId("tip-title");

test("行程資訊：顯示、新增、修改、排序、刪除，閱覽頁看得到", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await page.getByRole("link", { name: "行程資訊" }).click();
  await expect(page).toHaveURL(/\/tips$/);
  await expect(titles(page)).toHaveText([/^嚴島神社・潮汐/, /^交通建議/, /^小提醒/]);
  await expect(tips(page).getByText("滿潮", { exact: true })).toBeVisible();

  // 新增一個區塊，排在最後
  await tips(page).getByRole("button", { name: "新增區塊" }).click();
  const form = tips(page).getByRole("form", { name: "行程資訊區塊" });
  await form.getByLabel("標題", { exact: true }).fill("雨天備案");
  await form.getByLabel("第 1 條的小標題").fill("室內");
  await form.getByLabel("第 1 條的內容").fill("美術館與商店街");
  await form.getByRole("button", { name: "新增" }).click();
  await expect(titles(page)).toHaveText([/^嚴島神社・潮汐/, /^交通建議/, /^小提醒/, /^雨天備案/]);
  await expect(tips(page).getByText("美術館與商店街")).toBeVisible();

  // 修改與上移
  await tips(page).getByRole("button", { name: "編輯「雨天備案」" }).click();
  await tips(page).getByRole("form", { name: "行程資訊區塊" }).getByLabel("標題", { exact: true }).fill("下雨時");
  await tips(page).getByRole("button", { name: "儲存" }).click();
  await tips(page).getByRole("button", { name: "把「下雨時」往前移" }).click();
  await expect(titles(page)).toHaveText([/^嚴島神社・潮汐/, /^交通建議/, /^下雨時/, /^小提醒/]);

  // 閱覽頁看得到
  await page.getByRole("link", { name: "帶出門看 →" }).click();
  const viewTips = page.getByTestId("travel-tips");
  await viewTips.getByText("下雨時").click();
  await expect(viewTips.getByText("美術館與商店街")).toBeVisible();

  // 刪除後恢復原本的三個區塊
  await page.goBack();
  page.once("dialog", (dialog) => dialog.accept());
  await tips(page).getByRole("button", { name: "刪除「下雨時」" }).click();
  await expect(titles(page)).toHaveText([/^嚴島神社・潮汐/, /^交通建議/, /^小提醒/]);
});
