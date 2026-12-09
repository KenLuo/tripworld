import { expect, test } from "@playwright/test";

// 一次性邀請連結：管理者產生連結、家人點開看到邀請頁並前往 Google 登入；撤銷或亂打的連結顯示失效。
// Google 那一段不連真的服務（帳號建立、加入名單與行程由 src/auth/auth.test.ts 以假的 Google 回應驗證）。

test("一次性邀請連結：產生、點開前往 Google 登入、撤銷後失效", async ({ page, browser }) => {
  await page.goto("/admin/invites");
  const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "一次性邀請連結" }) });
  await form.getByLabel("給誰（備註，可不填）").fill("e2e 媽媽");
  await form.getByLabel("登入後加入的行程").selectOption("");
  await form.getByRole("button", { name: "產生連結" }).click();
  const result = page.getByTestId("invite-link-result");
  await expect(result).toBeVisible();
  const url = await result.locator("input").inputValue();
  expect(url).toMatch(/\/join\/[A-Za-z0-9_-]{32}$/);
  await expect(page.getByTestId("invite-links")).toContainText("e2e 媽媽");

  // 家人：沒有登入的瀏覽器點開連結
  const guestContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await guestContext.newPage();
  let googleUrl: string | null = null;
  await guest.route("https://accounts.google.com/**", async (route) => {
    googleUrl = route.request().url();
    await route.fulfill({ status: 200, contentType: "text/html", body: "<p>Google</p>" });
  });
  await guest.goto(url);
  await expect(guest.getByRole("heading", { name: "歡迎加入 TripWorld" })).toBeVisible();
  await guest.getByRole("button", { name: "使用 Google 登入並加入" }).click();
  await expect.poll(() => googleUrl).toContain("accounts.google.com");

  // 管理者撤銷後，連結失效
  const row = page.getByTestId("invite-links").locator("li").filter({ hasText: "e2e 媽媽" });
  await row.getByRole("button", { name: "撤銷" }).click();
  await expect(page.getByTestId("invite-links").locator("li").filter({ hasText: "e2e 媽媽" })).toHaveCount(0);
  await guest.goto(url);
  await expect(guest.getByTestId("join-unavailable")).toBeVisible();

  await guest.goto("/join/not-a-real-token");
  await expect(guest.getByTestId("join-unavailable")).toBeVisible();
  await guestContext.close();
});
