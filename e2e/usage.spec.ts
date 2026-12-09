import { expect, test } from "@playwright/test";
import { Pool } from "pg";

import { E2E_FAMILY_STORAGE, e2eDatabaseUrl } from "./env";

// 里程碑三 T30：用量管理頁。管理者看得到每人與每趟的用量、調整上限並立即生效、改回預設；
// 非管理者看不到。

test("用量管理：管理者調整上限、改回預設；非管理者看不到", async ({ page, browser }) => {
  try {
    await page.goto("/admin/usage");
    await expect(page.getByRole("heading", { name: "用量管理" })).toBeVisible();
    await expect(page.getByTestId("quota-row")).toHaveCount(6);
    await expect(page.getByTestId("usage-users")).toContainText("e2e-owner@example.com");
    await expect(page.getByTestId("usage-trips")).toBeVisible();

    const row = page.getByTestId("quota-row").filter({ hasText: "每人每天 AI 次數" });
    await expect(row).toContainText("預設值");
    await row.getByLabel(/每人每天 AI 次數/).fill("abc");
    await row.getByRole("button", { name: "儲存" }).click();
    await expect(row.getByRole("alert")).toContainText("請填 0 到 1000 的整數");
    await row.getByLabel(/每人每天 AI 次數/).fill("7");
    await row.getByRole("button", { name: "儲存" }).click();
    await expect(row).toContainText("已儲存");
    await expect(row).toContainText("預設 50");

    // 重新整理仍是新的數值
    await page.reload();
    const again = page.getByTestId("quota-row").filter({ hasText: "每人每天 AI 次數" });
    await expect(again.getByLabel(/每人每天 AI 次數/)).toHaveValue("7");
    await again.getByRole("button", { name: "改回預設" }).click();
    await expect(again).toContainText("已改回預設值");
    await expect(again.getByLabel(/每人每天 AI 次數/)).toHaveValue("50");

    // 非管理者
    const familyContext = await browser.newContext({ storageState: E2E_FAMILY_STORAGE });
    const family = await familyContext.newPage();
    await family.goto("/admin/usage");
    await expect(family.getByTestId("usage-forbidden")).toBeVisible();
    await expect(family.getByTestId("quota-row")).toHaveCount(0);
    await familyContext.close();
  } finally {
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("delete from quota where scope = 'user_daily_ai'");
    await pool.end();
  }
});
