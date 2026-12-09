import { expect, test } from "@playwright/test";

import { Pool } from "pg";

import { E2E_FAMILY_EMAIL, E2E_FAMILY_STORAGE, e2eDatabaseUrl } from "./env";
import { evidence } from "./evidence";

// 里程碑三 T31：出發前檢查。擁有者看得到座標狀態、各服務、人工清單，下載的備份含訂位與記錄；
// 同行編輯者看不到這一頁，也下載不到備份。

test("出發前檢查：擁有者下載備份、勾清單；同行編輯者看不到", async ({ page, browser }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  try {
    await page.goto(`/trips/${tripId}`);
    const memberForm = page.locator("form").filter({ has: page.getByLabel("成員信箱") });
    await memberForm.getByLabel("成員信箱").fill(E2E_FAMILY_EMAIL);
    await memberForm.getByRole("button", { name: "加入", exact: true }).click();
    await expect(page.getByText(`已加入 ${E2E_FAMILY_EMAIL}`)).toBeVisible();

    await page.getByRole("link", { name: "打開出發前檢查" }).click();
    await expect(page.getByRole("heading", { name: "出發前檢查" })).toBeVisible();
    await expect(page.getByTestId("geo-status")).toBeVisible();
    await expect(page.getByTestId("service-weather")).toContainText("已設定");
    await expect(page.getByTestId("service-storage")).toContainText("已設定");

    // 下載備份
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "下載備份" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^tripworld-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/);
    const chunks: Buffer[] = [];
    for await (const chunk of (await download.createReadStream())!) chunks.push(chunk as Buffer);
    const backup = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    expect(backup).toMatchObject({ format: "tripworld-trip-backup", version: 1, trip: { id: tripId } });
    expect(backup.items.length).toBeGreaterThan(5);
    expect(backup.members).toHaveLength(2);
    expect(backup.places.every((p: { geoLat: unknown }) => p.geoLat === null)).toBe(true);

    // 人工清單：只有這趟出門前的準備，不含系統驗收（服務試過、預算警示、離線打卡測試）；打勾後重新整理仍在
    const checklist = page.getByRole("list", { name: "人工確認清單" });
    await expect(checklist.getByRole("checkbox")).toHaveCount(5);
    await expect(checklist).not.toContainText("服務都在正式網站試過");
    await expect(checklist).not.toContainText("預算警示");
    await expect(checklist).not.toContainText("打卡一次");
    await expect(page.getByText("結果記入交接文件")).toHaveCount(0);
    await checklist.getByLabel(/飛航模式下打開過閱覽頁/).click();
    await expect(checklist.getByLabel(/飛航模式下打開過閱覽頁/)).toBeChecked();
    await expect(checklist).toContainText("已完成 1 / 5");
    await page.getByRole("heading", { name: "人工確認" }).scrollIntoViewIfNeeded();
    await evidence(page, "出發前檢查：人工確認只列這趟出門前的準備（5 項）");
    await page.reload();
    await expect(page.getByRole("list", { name: "人工確認清單" })).toContainText("已完成 1 / 5");

    // 同行編輯者
    const familyContext = await browser.newContext({ storageState: E2E_FAMILY_STORAGE });
    const family = await familyContext.newPage();
    await family.goto(`/trips/${tripId}`);
    await expect(family.getByRole("heading", { name: /廣島散步/ })).toBeVisible();
    await expect(family.getByRole("link", { name: "打開出發前檢查" })).toHaveCount(0);
    const response = await family.request.get(`/api/trips/${tripId}/export`);
    expect(response.status()).toBe(403);
    await family.goto(`/trips/${tripId}/preflight`);
    await expect(family.getByRole("heading", { name: "出發前檢查" })).toHaveCount(0);
    await familyContext.close();
  } finally {
    // 範例行程回到原樣：移除這次加入的成員。
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query(
      "delete from trip_member where trip_id = $1 and user_id = (select id from \"user\" where email = $2)",
      [tripId, E2E_FAMILY_EMAIL],
    );
    await pool.end();
  }
});
