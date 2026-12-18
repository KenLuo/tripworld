import { expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";
import sharp from "sharp";

import { e2eDatabaseUrl } from "./env";

// 里程碑三 T29：計畫與實際對照。範例行程記下照計畫、有變動、跳過、計畫外與一張照片，
// 旅途回顧頁正確標示四種狀態與統計；景點卡改用自己的照片再改回；
// 訪客預設看不到記錄，擁有者開放短文後看得到短文但看不到照片與姓名。

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8AARAwM/xkYAB3sA/3W0ZgyAAAAAElFTkSuQmCC",
  "base64",
);
const view = (page: Page) => page.getByTestId("travel-view");
const itemOf = (page: Page, title: string) => view(page).getByTestId("travel-item").filter({ hasText: title });
const stat = (page: Page, key: string) => page.getByTestId(`stat-${key}`).locator("span").first();

test("旅途回顧：四種狀態與統計、景點卡改用自己的照片、訪客依分享設定", async ({ page, context, browser }) => {
  await context.route("https://e2e-account.r2.cloudflarestorage.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/webp", body: PNG }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];
  const guestContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });

  try {
    // 在閱覽頁記下四種狀態與一張照片
    await page.goto(`/trips/${tripId}/view?day=2026-06-06`);
    await page.waitForLoadState("networkidle");
    const dome = itemOf(page, "參觀原爆圓頂館");
    await dome.getByRole("group", { name: "打卡" }).getByRole("button", { name: "照計畫" }).click();
    await expect(dome.getByTestId("record-line")).toHaveCount(1);
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#a73" } }).jpeg().toBuffer();
    await dome.getByLabel("加照片").setInputFiles([{ name: "dome.jpg", mimeType: "image/jpeg", buffer: photo }]);
    await expect(dome.getByTestId("record-photo")).toHaveCount(1);

    const museum = itemOf(page, "廣島和平紀念資料館");
    await museum.getByRole("group", { name: "打卡" }).getByRole("button", { name: "有變動" }).click();
    await expect(museum.getByTestId("record-line")).toHaveCount(1);
    await museum.getByRole("button", { name: "寫短文" }).click();
    await museum.getByRole("textbox", { name: "短文" }).fill("人太多，只看了一半");
    await museum.getByRole("button", { name: "送出短文" }).click();
    await expect(museum.getByTestId("record-line")).toHaveCount(2);

    const cranes = itemOf(page, "參觀紙鶴塔");
    await cranes.getByRole("group", { name: "打卡" }).getByRole("button", { name: "跳過" }).click();
    await expect(cranes.getByTestId("record-line")).toHaveCount(1);

    await view(page).getByRole("button", { name: "在晚上補記計畫外的項目" }).click();
    const form = view(page).getByRole("form", { name: "補記計畫外的項目" });
    await form.getByLabel("名稱").fill("路邊的檸檬汽水");
    await form.getByLabel("短文").fill("瀨戶田檸檬");
    await form.getByRole("button", { name: "補記" }).click();
    await expect(itemOf(page, "路邊的檸檬汽水").getByTestId("record-status")).toHaveText("計畫外");

    // 旅途回顧：統計與四種狀態
    await view(page).getByRole("link", { name: "旅途回顧" }).click();
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/journal$`));
    const journal = page.getByTestId("journal");
    await expect(stat(page, "as_planned")).toHaveText("1");
    await expect(stat(page, "changed")).toHaveText("1");
    await expect(stat(page, "skipped")).toHaveText("1");
    await expect(stat(page, "unplanned")).toHaveText("1");
    await expect(stat(page, "notes")).toHaveText("2");
    await expect(stat(page, "photos")).toHaveText("1");
    await page.getByLabel("只看有記錄的項目").check();
    await expect(journal.getByTestId("journal-day")).toHaveCount(1);
    const items = journal.getByTestId("journal-item");
    await expect(items).toHaveCount(4);
    await expect(items.filter({ hasText: "參觀原爆圓頂館" }).getByTestId("record-status")).toHaveText("照計畫");
    await expect(items.filter({ hasText: "參觀原爆圓頂館" }).getByTestId("journal-photo")).toHaveCount(1);
    await expect(items.filter({ hasText: "廣島和平紀念資料館" }).getByTestId("record-status")).toHaveText("有變動");
    await expect(items.filter({ hasText: "廣島和平紀念資料館" }).getByTestId("journal-note")).toContainText("測試擁有者：人太多，只看了一半");
    await expect(items.filter({ hasText: "參觀紙鶴塔" }).getByTestId("record-status")).toHaveText("跳過");
    await expect(items.filter({ hasText: "路邊的檸檬汽水" }).getByTestId("record-status")).toHaveText("計畫外");

    // 景點卡改用自己的照片，再改回示意圖
    await page.goto(`/trips/${tripId}/places`);
    const card = page.getByRole("article", { name: "和平紀念公園・原爆圓頂" });
    await card.getByRole("button", { name: "改用自己的照片" }).click();
    await card.getByRole("button", { name: "用這張" }).click();
    await expect(card.getByTestId("place-cover")).toBeVisible();
    await expect(card.getByRole("img", { name: /我們拍的/ })).toHaveAttribute("src", /\/photos\/.+-thumb\.webp\?X-Amz-/);
    await card.getByRole("button", { name: "改回示意圖" }).click();
    await expect(card.getByTestId("place-cover")).toHaveCount(0);

    // 訪客：預設看不到記錄，也沒有回顧頁
    await page.goto(`/trips/${tripId}`);
    const panel = page.getByTestId("share-links");
    await panel.getByLabel("連結名稱").fill("回顧");
    await panel.getByLabel("分享密碼").fill("hiroshima-2026");
    await panel.getByRole("button", { name: "建立分享連結" }).click();
    const url = (await panel.getByTestId("share-created-url").textContent())!;
    const guest = await guestContext.newPage();
    await guest.goto(url);
    await guest.getByLabel("分享密碼").fill("hiroshima-2026");
    await guest.getByRole("button", { name: "查看行程" }).click();
    await expect(view(guest)).toBeVisible();
    await guest.goto(`${url}?day=2026-06-06`);
    await expect(itemOf(guest, "參觀原爆圓頂館")).toBeVisible();
    await expect(itemOf(guest, "參觀原爆圓頂館").getByTestId("record-status")).toHaveCount(0);
    await expect(view(guest).getByRole("link", { name: "旅途回顧" })).toHaveCount(0);

    // 擁有者開放短文：訪客看得到狀態與短文，姓名與照片仍隱藏
    await panel.getByTestId("share-link").filter({ hasText: "回顧" }).getByLabel("旅途短文與打卡").click();
    await expect(panel.getByTestId("share-link").filter({ hasText: "回顧" }).getByLabel("旅途短文與打卡")).toBeChecked();
    await guest.reload();
    await view(guest).getByRole("link", { name: "旅途回顧" }).click();
    await expect(guest).toHaveURL(/\/s\/[A-Za-z0-9_-]+\/journal$/);
    await expect(stat(guest, "changed")).toHaveText("1");
    await expect(stat(guest, "photos")).toHaveText("0");
    const guestNote = guest.getByTestId("journal-note").filter({ hasText: "人太多" });
    await expect(guestNote).toContainText("同行成員：人太多，只看了一半");
    await expect(guest.getByText("測試擁有者")).toHaveCount(0);
    await expect(guest.getByTestId("journal-photo")).toHaveCount(0);
  } finally {
    await guestContext.close();
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("update trip_place set cover_photo_id = null where trip_id = $1", [tripId]);
    await pool.query("delete from photo where trip_id = $1", [tripId]);
    await pool.query("delete from item_record where trip_id = $1", [tripId]);
    await pool.query("delete from item where trip_id = $1 and title = '路邊的檸檬汽水'", [tripId]);
    await pool.query("delete from share_link where trip_id = $1 and label = '回顧'", [tripId]);
    await pool.end();
  }
});
