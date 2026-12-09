import { expect, test } from "@playwright/test";
import { Pool } from "pg";

import { createDb } from "../src/db/client";
import { placeIllustrations } from "../src/db/schema";
import { getTripView } from "../src/trip/core";
import { E2E_R2_SECRET, e2eDatabaseUrl } from "./env";

// 里程碑二 T23：景點示意圖的顯示。生成需要真的圖像服務，由單元測試以假的服務驗證；
// 這裡直接寫入一筆已生成的示意圖，檢查景點頁、閱覽頁、管理者的試產頁與離線。
// 圖片網址指向 R2（假的帳號），請求由測試攔截，回傳一張小圖。

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8AARAwM/xkYAB3sA/3W0ZgyAAAAAElFTkSuQmCC",
  "base64",
);

async function addIllustration(tripId: string) {
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  try {
    const db = createDb(pool);
    const view = await getTripView(db, tripId);
    const item = view.segments
      .flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items)))
      .find((i) => i.title.includes("嚴島神社") && i.placeId);
    const placeId = item!.placeId!;
    await db
      .insert(placeIllustrations)
      .values({ placeId, storageKey: `illustrations/${placeId}/b1-openai-e2e.webp`, thumbKey: `illustrations/${placeId}/b1-openai-e2e-thumb.webp`, styleVersion: "b1-openai" })
      .onConflictDoNothing();
  } finally {
    await pool.end();
  }
}

test("景點示意圖：景點頁與閱覽頁顯示並標示「示意圖」，網址是限時簽章；沒有設定圖像服務時不出現產生按鈕；離線也看得到", async ({ page, context }) => {
  const requested: string[] = [];
  await context.route("https://e2e-account.r2.cloudflarestorage.com/**", (route) => {
    requested.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "image/webp", body: PNG });
  });

  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = page.url().match(/trips\/([0-9a-f-]{36})/)![1];
  await addIllustration(tripId);

  // 景點頁
  await page.goto(`/trips/${tripId}/places`);
  const card = page.getByRole("article", { name: "嚴島神社" });
  const figure = card.getByTestId("place-illustration");
  await expect(figure).toContainText("示意圖");
  const img = figure.getByRole("img", { name: "嚴島神社的示意圖" });
  await expect(img).toHaveJSProperty("complete", true);
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(3);
  const src = (await img.getAttribute("src"))!;
  expect(src).toMatch(/^https:\/\/e2e-account\.r2\.cloudflarestorage\.com\/e2e-bucket\/illustrations\/.+-thumb\.webp\?X-Amz-Algorithm=AWS4-HMAC-SHA256&/);
  expect(src).toContain("X-Amz-Expires=86400");
  expect(src).not.toContain(E2E_R2_SECRET);
  // 沒有圖像服務的金鑰：不出現產生按鈕
  await expect(page.getByRole("button", { name: /產生示意圖|為還沒有示意圖的景點產生/ })).toHaveCount(0);
  // 其他景點沒有圖
  await expect(page.getByTestId("place-illustration")).toHaveCount(1);

  // 管理者的試產頁：列出兩家服務的狀態，已生成的那一張在 OpenAI 欄
  await page.goto(`/admin/illustrations?trip=${tripId}`);
  await expect(page.getByText("儲存（R2）：已設定")).toBeVisible();
  await expect(page.getByText(/OpenAI：未設定金鑰/)).toBeVisible();
  await expect(page.getByRole("img", { name: "嚴島神社（OpenAI）" })).toBeVisible();

  // 閱覽頁：展開景點卡看到示意圖（存頁面時一併存下縮圖）
  await page.goto(`/trips/${tripId}/view?day=2026-06-04`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const item = page.getByTestId("travel-item").filter({ hasText: "前往嚴島神社" });
  await item.getByRole("button", { name: "看「嚴島神社」的景點卡" }).click();
  await expect(item.getByTestId("place-illustration")).toContainText("示意圖");
  await expect.poll(() => requested.filter((u) => u.includes("-thumb.webp")).length).toBeGreaterThan(0);

  // 縮圖依路徑（不含簽章）存在手機上
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const cache = await caches.open("tripworld-images-v1");
        return (await cache.keys()).map((r) => r.url);
      }),
    )
    .toEqual([expect.stringMatching(/^https:\/\/e2e-account\.r2\.cloudflarestorage\.com\/e2e-bucket\/illustrations\/.+-thumb\.webp$/)]);

  // 離線：重新打開閱覽頁，景點卡的示意圖仍然顯示
  await context.setOffline(true);
  await context.unroute("https://e2e-account.r2.cloudflarestorage.com/**");
  await page.reload();
  const offlineItem = page.getByTestId("travel-item").filter({ hasText: "前往嚴島神社" });
  await offlineItem.getByRole("button", { name: "看「嚴島神社」的景點卡" }).click();
  const offlineImg = offlineItem.getByRole("img", { name: "嚴島神社的示意圖" });
  await expect(offlineImg).toHaveJSProperty("complete", true);
  expect(await offlineImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(3);
  await context.setOffline(false);
});
