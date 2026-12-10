import { expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";
import sharp from "sharp";

import { e2eDatabaseUrl } from "./env";
import { evidence } from "./evidence";

// 里程碑三 T27：在閱覽頁的項目上加照片（一次兩張，放在同一筆記錄）、看縮圖、刪除。
// 伺服器送往假 R2 的上傳由 e2e/fake-r2.mjs 回應成功；瀏覽器讀圖的請求在這裡攔截回一張小圖。
// 去除 GPS 與重新壓縮由單元測試（src/photos/service.test.ts）驗證。

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8AARAwM/xkYAB3sA/3W0ZgyAAAAAElFTkSuQmCC",
  "base64",
);
const view = (page: Page) => page.getByTestId("travel-view");

test("旅途照片：一次加兩張、看到縮圖與大圖連結、刪除；縮圖網址是限時簽章", async ({ page, context }) => {
  await context.route("https://e2e-account.r2.cloudflarestorage.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/webp", body: PNG }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  const photo = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#3a7" } })
    .jpeg()
    .withExif({ IFD2: { DateTimeOriginal: "2026:06:06 10:15:00" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "34/1 23/1 0/1" } })
    .toBuffer();

  try {
    await page.goto(`/trips/${tripId}/view?day=2026-06-06`);
    const item = view(page).getByTestId("travel-item").filter({ hasText: "廣島城與縮景園二擇一" });
    const uploads: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith(`/api/trips/${tripId}/photos`)) uploads.push(request.method());
    });
    // 選檔前等頁面可以操作（檔案選擇不像點擊會自動重試）。
    await page.waitForLoadState("networkidle");

    // #97：照計畫、有變動、跳過、短文、照片五個按鈕排成一排，短文與照片有圖示
    const actions = item.getByTestId("record-actions");
    await actions.scrollIntoViewIfNeeded();
    const tools = actions.locator(":scope > button, :scope > label");
    await expect(tools).toHaveCount(5);
    const tops = await tools.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    await expect(actions.getByRole("button", { name: "寫短文" }).locator("svg")).toBeVisible();
    await expect(actions.locator("label").filter({ hasText: "照片" }).locator("svg")).toBeVisible();
    await evidence(page, "閱覽頁：打卡、短文、照片五個按鈕排成一排");
    await item.getByLabel("加照片").setInputFiles([
      { name: "a.jpg", mimeType: "image/jpeg", buffer: photo },
      { name: "b.jpg", mimeType: "image/jpeg", buffer: photo },
    ]);

    // 兩張放在同一筆記錄
    await expect(item.getByTestId("record-photo")).toHaveCount(2);
    await expect(item.getByTestId("record-line")).toHaveCount(1);
    expect(uploads).toEqual(["POST", "POST"]);
    const thumb = item.getByRole("img", { name: "旅途照片" }).first();
    await expect(thumb).toHaveJSProperty("complete", true);
    expect(await thumb.getAttribute("src")).toMatch(
      new RegExp(`^https://e2e-account\\.r2\\.cloudflarestorage\\.com/e2e-bucket/photos/${tripId}/.+-thumb\\.webp\\?X-Amz-Algorithm=AWS4-HMAC-SHA256&`),
    );
    expect(await item.getByRole("link", { name: "看大圖" }).first().getAttribute("href")).toMatch(/\/photos\/.+[0-9a-f]\.webp\?X-Amz-/);

    // 刪除一張；刪掉最後一張時，只有照片的記錄一併消失
    page.on("dialog", (dialog) => dialog.accept());
    await item.getByRole("button", { name: "刪除照片" }).first().click();
    await expect(item.getByTestId("record-photo")).toHaveCount(1);
    await item.getByRole("button", { name: "刪除照片" }).click();
    await expect(item.getByTestId("record-photo")).toHaveCount(0);
    await expect(item.getByTestId("record-line")).toHaveCount(0);
  } finally {
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("delete from photo where trip_id = $1", [tripId]);
    await pool.query("delete from item_record where trip_id = $1", [tripId]);
    await pool.end();
  }
});
