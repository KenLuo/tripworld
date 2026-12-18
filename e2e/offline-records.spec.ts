import { expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";
import sharp from "sharp";

import { E2E_FAMILY_EMAIL, E2E_FAMILY_STORAGE, e2eDatabaseUrl } from "./env";

// 里程碑三 T28：離線記錄。家人在沒有網路時打卡、寫短文、加照片、補記計畫外的項目，
// 重新打開頁面仍顯示「尚未送出」；恢復連線後自動依序送出，擁有者看得到；
// 伺服器拒絕的那筆留在手機上並標示原因，可以刪除。

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8AARAwM/xkYAB3sA/3W0ZgyAAAAAElFTkSuQmCC",
  "base64",
);
const view = (page: Page) => page.getByTestId("travel-view");
const choiceItem = (page: Page) => view(page).getByTestId("travel-item").filter({ hasText: "廣島城與縮景園二擇一" });

test("離線記錄：沒有網路時記下的，重新打開仍在，恢復連線後自動送出；被拒絕的保留原因", async ({ page, browser }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];
  const viewUrl = `/trips/${tripId}/view?day=2026-06-06`;

  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  await pool.query(
    "insert into trip_member (trip_id, user_id, role) select $1, id, 'editor' from \"user\" where email = $2 on conflict do nothing",
    [tripId, E2E_FAMILY_EMAIL],
  );
  const familyContext = await browser.newContext({ storageState: E2E_FAMILY_STORAGE });
  await familyContext.route("https://e2e-account.r2.cloudflarestorage.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/webp", body: PNG }),
  );
  const family = await familyContext.newPage();
  const sent: string[] = [];
  // 只記實際送達的（離線時的嘗試會失敗，不算）
  family.on("requestfinished", (request) => {
    if (request.method() === "POST" && /\/api\/trips\/[^/]+\/(records|photos)$/.test(request.url())) sent.push(request.url().split("/").pop()!);
  });

  try {
    // 家人先在有網路時打開一次，讓 Service Worker 把這一頁存好
    await family.goto(viewUrl);
    await family.evaluate(() => navigator.serviceWorker.ready);
    await family.reload();
    await expect(view(family)).toBeVisible();
    await expect
      .poll(() => family.evaluate(async () => (await (await caches.open("tripworld-pages-v1")).keys()).length))
      .toBeGreaterThan(0);
    await family.waitForLoadState("networkidle");

    // 沒有網路：打卡、寫短文、加照片、補記
    await familyContext.setOffline(true);
    const item = choiceItem(family);
    await item.getByRole("group", { name: "打卡" }).getByRole("button", { name: "有變動" }).click();
    await expect(item.getByTestId("pending-record")).toHaveCount(1);
    await expect(item.getByTestId("record-status")).toHaveText("有變動");
    await item.getByRole("button", { name: "寫短文" }).click();
    await item.getByRole("textbox", { name: "短文" }).fill("下雨改去縮景園");
    await item.getByRole("button", { name: "送出短文" }).click();
    await expect(item.getByTestId("pending-record")).toHaveCount(2);
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#37a" } }).jpeg().toBuffer();
    await item.getByLabel("加照片").setInputFiles([{ name: "a.jpg", mimeType: "image/jpeg", buffer: photo }]);
    await expect(item.getByTestId("pending-photo")).toHaveCount(1);
    await view(family).getByRole("button", { name: "在晚上補記計畫外的項目" }).click();
    const form = view(family).getByRole("form", { name: "補記計畫外的項目" });
    await form.getByLabel("名稱").fill("雨中的咖啡店");
    await form.getByRole("button", { name: "補記" }).click();
    await expect(view(family).getByTestId("pending-unplanned")).toContainText("雨中的咖啡店");
    await expect(family.getByTestId("outbox-banner")).toContainText("4 筆記錄尚未送出");
    await expect(item.getByTestId("pending-record").first()).toContainText("尚未送出");

    // 沒有網路時重新打開：還在
    await family.reload();
    await expect(family.getByTestId("travel-offline")).toBeVisible();
    await expect(choiceItem(family).getByTestId("pending-record")).toHaveCount(2);
    await expect(choiceItem(family).getByTestId("pending-photo")).toHaveCount(1);
    await expect(family.getByTestId("outbox-banner")).toContainText("4 筆記錄尚未送出");
    expect(sent).toEqual([]);

    // 恢復連線：自動依序送出，畫面換成伺服器的記錄
    await familyContext.setOffline(false);
    await expect(family.getByTestId("outbox-banner")).toHaveCount(0, { timeout: 20_000 });
    await expect(choiceItem(family).getByTestId("pending-record")).toHaveCount(0);
    await expect(choiceItem(family).getByTestId("record-line")).toHaveCount(3);
    await expect(choiceItem(family).getByTestId("record-photo")).toHaveCount(1);
    await expect(view(family).getByTestId("travel-item").filter({ hasText: "雨中的咖啡店" }).getByTestId("record-status")).toHaveText("計畫外");
    expect(sent).toEqual(["records", "records", "photos", "records"]);

    // 擁有者看得到家人的記錄
    await page.goto(viewUrl);
    await expect(choiceItem(page).getByTestId("record-line").filter({ hasText: "測試家人" })).toHaveCount(3);
    await expect(choiceItem(page).getByTestId("record-status")).toHaveText("有變動");
    await expect(view(page).getByTestId("travel-item").filter({ hasText: "雨中的咖啡店" })).toBeVisible();

    // 伺服器拒絕：留在手機上並標示原因，重新打開仍在，可以刪除
    await family.route(`**/api/trips/${tripId}/records`, (route) =>
      route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "測試用的拒絕" }) }),
    );
    await choiceItem(family).getByRole("group", { name: "打卡" }).getByRole("button", { name: "跳過" }).click();
    const rejected = choiceItem(family).getByTestId("pending-record");
    await expect(rejected).toContainText("無法送出：測試用的拒絕");
    await expect(family.getByTestId("outbox-banner")).toContainText("1 筆無法送出");
    await family.unroute(`**/api/trips/${tripId}/records`);
    await family.reload();
    await expect(choiceItem(family).getByTestId("pending-record")).toContainText("無法送出：測試用的拒絕");
    await choiceItem(family).getByTestId("pending-record").getByRole("button", { name: "刪除" }).click();
    await expect(choiceItem(family).getByTestId("pending-record")).toHaveCount(0);
    await expect(family.getByTestId("outbox-banner")).toHaveCount(0);
    await expect(choiceItem(family).getByTestId("record-status")).toHaveText("有變動");
  } finally {
    await familyContext.close();
    await pool.query("delete from photo where trip_id = $1", [tripId]);
    await pool.query("delete from item_record where trip_id = $1", [tripId]);
    await pool.query("delete from item where trip_id = $1 and title = '雨中的咖啡店'", [tripId]);
    await pool.query(
      "delete from trip_member where trip_id = $1 and user_id = (select id from \"user\" where email = $2)",
      [tripId, E2E_FAMILY_EMAIL],
    );
    await pool.end();
  }
});
