import { expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";

import { hiroshima } from "../src/seed/hiroshima";
import { e2eDatabaseUrl } from "./env";
import { evidence } from "./evidence";
import { expectCleanLoad } from "./hydration";

// 里程碑一 T9 的驗收：載入廣島範例行程後，六天內容與舊行程逐項一致；
// 手機寬度可完成新增與拖曳。

const dayPanel = (page: Page) => page.getByRole("region", { name: "當日行程" });
// Next 16 會把前一頁隱藏保留（城市與天數頁也有儲存提示），所以限定在每日畫面內。
const saved = (page: Page) => expect(dayPanel(page).getByTestId("save-status")).toHaveText("");
const titles = (page: Page) => dayPanel(page).getByTestId("item-title");

test("廣島範例行程：六天的標題與項目和舊行程逐項一致", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  // 已經排過的行程，從列表點進去直接是每日行程。
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  await expect(page.getByTestId("day-tab")).toHaveCount(6);

  const days = hiroshima.segments.flatMap((s) => s.days);
  const dates = ["6/4（四）", "6/5（五）", "6/6（六）", "6/7（日）", "6/8（一）", "6/9（二）"];
  for (const [index, day] of days.entries()) {
    await page.getByTestId("day-tab").nth(index).click();
    await expect(page.getByTestId("day-date")).toHaveText(dates[index]);
    await expect(dayPanel(page).getByTestId("variant-title")).toHaveText(day.primary.title!);
    await expect(titles(page)).toHaveText(day.primary.items.map((item) => item.title));
  }

  // 6/6：廣島城與縮景園二擇一
  await page.getByTestId("day-tab").nth(2).click();
  await expect(dayPanel(page).getByText("二擇一", { exact: true })).toBeVisible();
  await expect(dayPanel(page).getByText("縮景園", { exact: true })).toBeVisible();

  // 6/8：兔子島備案只有說明，沒有項目
  await page.getByTestId("day-tab").nth(4).click();
  await page.getByRole("tab", { name: "備案：兔子島" }).click();
  await expect(dayPanel(page).getByTestId("variant-title")).toHaveText("大久野島（兔子島）");
  await expect(dayPanel(page).getByText("適用：對尾道興趣不大時")).toBeVisible();
  await expect(titles(page)).toHaveCount(0);
});

test("每日畫面：天氣的取得時間以行程時區顯示，直接打開沒有 hydration 錯誤", async ({ page, browser }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  // 天氣由排程取得（會連外），這裡直接寫入一筆，只檢查顯示。
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  try {
    await pool.query("update trip_day set weather = $1 where segment_id in (select id from trip_segment where trip_id = $2)", [
      JSON.stringify({ highC: 24, lowC: 17, rainProbability: 30, provider: "Open-Meteo", fetchedAt: "2026-12-09T07:24:32.000Z" }),
      tripId,
    ]);
  } finally {
    await pool.end();
  }

  await expectCleanLoad(browser, `/trips/${tripId}/days?day=2026-06-05`, async (day) => {
    // 廣島行程的時區是 Asia/Tokyo：07:24 UTC → 16:24
    await expect(dayPanel(day).getByText(/^資料來源：/)).toHaveText("資料來源：Open-Meteo，取得於 2026/12/9 16:24（當地時間）");
  });
});

test("手機寬度：新增項目、拖曳排序、移到未排入再排回", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("尾道小旅");
  await page.getByLabel("出發日期").fill("2027-04-01");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("尾道");
  await page.getByLabel("第 1 個城市的晚數").fill("2");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "每日行程" }).click();
  await expect(page.getByTestId("day-tab")).toHaveCount(3);

  for (const title of ["千光寺", "貓之細道", "尾道拉麵"]) {
    await page.getByRole("button", { name: "下午", exact: true }).click();
    await page.getByLabel("項目名稱").fill(title);
    await page.getByRole("button", { name: "新增", exact: true }).click();
    await expect(titles(page).filter({ hasText: title })).toBeVisible();
    await saved(page);
  }
  await expect(titles(page)).toHaveText(["千光寺", "貓之細道", "尾道拉麵"]);

  // 把「尾道拉麵」拖到最前面
  const handle = page.getByRole("button", { name: "拖曳調整「尾道拉麵」的順序或時段" });
  // 卡片左欄直排按鈕後較高；先讓第一張卡片在畫面中間，起點與終點都在畫面內、不被固定的日期列蓋住。
  await dayPanel(page)
    .getByTestId("item")
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect(handle).toBeInViewport();
  const from = (await handle.boundingBox())!;
  const to = (await dayPanel(page).getByTestId("item").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y - 10, { steps: 5 });
  await page.mouse.move(from.x + from.width / 2, Math.max(to.y - 10, 5), { steps: 20 });
  await page.mouse.up();
  await expect(titles(page)).toHaveText(["尾道拉麵", "千光寺", "貓之細道"]);
  await saved(page);
  await page.reload();
  await expect(titles(page)).toHaveText(["尾道拉麵", "千光寺", "貓之細道"]);

  // 拖到另一個時段：把「尾道拉麵」拖到空著的「傍晚」，時間跟著改成傍晚
  const ramen = page.getByRole("button", { name: "拖曳調整「尾道拉麵」的順序或時段" });
  const evening = dayPanel(page).getByTestId("period-evening");
  await expect(evening).toContainText("還沒有安排");
  await expect(dayPanel(page).getByTestId("period-all_day")).toContainText("尚無全日行程");
  // 卡片左欄直排按鈕後較高，起點與「傍晚」在手機畫面放不下又不碰底邊（拖到邊緣會自動捲動），
  // 這一步暫時把畫面拉高（寬度不變），把手捲到固定的日期列正下方。
  const phone = page.viewportSize()!;
  await page.setViewportSize({ width: phone.width, height: 1000 });
  const handleTop = (await ramen.boundingBox())!.y;
  await page.evaluate((dy) => window.scrollBy(0, dy), handleTop - 200);
  await expect(ramen).toBeInViewport();
  const start = (await ramen.boundingBox())!;
  const zone = (await evening.boundingBox())!;
  expect(zone.y + zone.height).toBeLessThan(1000 * 0.8);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, start.y + 10, { steps: 5 });
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 20 });
  await page.mouse.up();
  await expect(dayPanel(page).getByTestId("period-evening").getByTestId("item-title")).toHaveText(["尾道拉麵"]);
  await page.setViewportSize(phone);
  await saved(page);
  await page.reload();
  await expect(dayPanel(page).getByTestId("period-evening").getByTestId("item-title")).toHaveText(["尾道拉麵"]);
  await expect(dayPanel(page).getByTestId("period-afternoon").getByTestId("item-title")).toHaveText(["千光寺", "貓之細道"]);

  // 編輯：設為重點、改用鐘點，並移到未排入
  await page.getByRole("button", { name: "編輯「千光寺」" }).click();
  await page.getByRole("radio", { name: "鐘點" }).click();
  await page.getByLabel("開始時間").fill("10:30");
  await page.getByLabel("當日重點").check();
  await page.getByLabel("排在哪一天").selectOption({ label: "未排入（暫存區）" });
  await page.getByRole("button", { name: "儲存" }).click();
  await saved(page);
  await expect(titles(page)).toHaveText(["貓之細道", "尾道拉麵"]);
  await expect(page.getByTestId("unscheduled")).toContainText("千光寺");

  // 項目加上地點：測試環境沒有地圖服務金鑰，地點建為未驗證並提示原因
  await page.getByRole("button", { name: "編輯「貓之細道」" }).click();
  await page.getByLabel("地點").fill("貓之細道");
  await page.getByRole("button", { name: "儲存" }).click();
  await saved(page);
  await expect(dayPanel(page).getByTestId("notice")).toContainText("尚未設定地圖服務");
  const placeLink = dayPanel(page).getByRole("link", { name: /貓之細道/ });
  await expect(placeLink).toHaveAttribute("href", /google\.com\/maps\/search/);
  await expect(dayPanel(page).getByText("未驗證", { exact: true })).toBeVisible();

  // 從暫存區排回這一天：鐘點 10:30 會出現在上午
  await page.getByTestId("unscheduled").getByRole("button", { name: /排入/ }).click();
  await saved(page);
  await expect(dayPanel(page).getByTestId("period-morning")).toContainText("10:30");
  await expect(dayPanel(page).getByTestId("period-morning")).toContainText("重點");
});

test("每日畫面匯入確認信：自己填一筆最後一天的送機，核對後放進那一天", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("尾道送機");
  await page.getByLabel("出發日期").fill("2027-04-01");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("尾道");
  await page.getByLabel("第 1 個城市的晚數").fill("2");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "每日行程" }).click();
  await expect(page.getByTestId("day-tab")).toHaveCount(3);

  await dayPanel(page).getByRole("button", { name: /匯入確認信/ }).click();
  const dialog = page.getByRole("dialog", { name: "匯入確認信" });
  const fixed = dialog.getByRole("region", { name: "已確定的安排" });
  await fixed.getByRole("button", { name: "自己填一筆" }).click();
  const form = fixed.getByRole("form", { name: "新增安排" });
  await form.getByRole("radio", { name: "交通票" }).click();
  await form.getByLabel(/^名稱/).fill("送機 尾道飯店 → 廣島機場");
  await form.getByLabel("出發日期").fill("2027-04-03");
  await form.getByLabel("出發時間（選填）").fill("09:30");
  await form.getByLabel("出發地（車站、飯店或機場）").fill("尾道飯店");
  await form.getByLabel("目的地（車站、飯店或機場）").fill("廣島機場");
  await form.getByRole("button", { name: "儲存" }).click();
  await expect(dialog.getByRole("status")).toContainText("已放進 Day 3");
  await dialog.getByRole("button", { name: "關閉匯入確認信" }).click();

  await expect(page.getByTestId("day-date")).toHaveText("4/3（六）");
  await expect(titles(page).filter({ hasText: "送機 尾道飯店 → 廣島機場" })).toBeVisible();
});

test("手機寬度：匯入確認信與請 AI 排行程放在同一排", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);

  const tools = dayPanel(page).getByTestId("day-tools");
  const importButton = tools.getByRole("button", { name: /匯入確認信/ });
  const aiButton = tools.getByRole("button", { name: "請 AI 排行程" });
  await expect(importButton).toBeVisible();
  await expect(aiButton).toBeVisible();
  const [importBox, aiBox] = await Promise.all([importButton.boundingBox(), aiButton.boundingBox()]);
  // 兩個按鈕垂直置中對齊在同一排，AI 按鈕在右邊。
  expect(Math.abs(importBox!.y + importBox!.height / 2 - (aiBox!.y + aiBox!.height / 2))).toBeLessThan(4);
  expect(aiBox!.x).toBeGreaterThanOrEqual(importBox!.x + importBox!.width);
  await tools.scrollIntoViewIfNeeded();
  await evidence(page, "每日畫面：匯入確認信與請 AI 排行程在同一排");

  // 展開 AI 面板時佔滿整行，匯入確認信仍在上方。
  await aiButton.click();
  const panel = dayPanel(page).getByRole("region", { name: "請 AI 排行程" });
  await expect(panel).toBeVisible();
  const [toolsBox, panelBox, importAfter] = await Promise.all([tools.boundingBox(), panel.boundingBox(), importButton.boundingBox()]);
  expect(Math.abs(panelBox!.width - toolsBox!.width)).toBeLessThan(2);
  expect(panelBox!.y).toBeGreaterThanOrEqual(importAfter!.y + importAfter!.height);
});

test("手機寬度：時段標題旁的新增按鈕，新增的項目排在那個時段 #110", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("宮島一日");
  await page.getByLabel("出發日期").fill("2027-05-01");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("宮島");
  await page.getByLabel("第 1 個城市的晚數").fill("1");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "每日行程" }).click();
  await expect(page.getByTestId("day-tab")).toHaveCount(2);

  // 空的時段：標題旁就有新增按鈕，表單打開在那個時段內，預設是那個時段。
  const afternoon = dayPanel(page).getByTestId("period-afternoon");
  const addAfternoon = afternoon.getByRole("button", { name: "新增項目到下午" });
  await expect(addAfternoon).toBeVisible();
  await expect(dayPanel(page).getByTestId("period-add")).toHaveCount(6);
  await addAfternoon.scrollIntoViewIfNeeded();
  await evidence(page, "每日畫面：每個時段標題旁都有新增按鈕");
  await addAfternoon.click();
  await expect(afternoon.getByLabel("項目名稱")).toBeVisible();
  // 表單打開時先收起其他新增按鈕，避免同時開兩個表單。
  await expect(dayPanel(page).getByTestId("period-add")).toHaveCount(0);
  await afternoon.getByLabel("項目名稱").fill("嚴島神社");
  await evidence(page, "每日畫面：在下午標題旁按新增，表單出現在下午");
  await afternoon.getByRole("button", { name: "新增", exact: true }).click();
  await saved(page);
  await expect(afternoon.getByTestId("item-title")).toHaveText(["嚴島神社"]);

  // 已有項目的時段：標題旁仍有按鈕，新增的項目接在同一時段。
  await afternoon.getByRole("button", { name: "新增項目到下午" }).click();
  await afternoon.getByLabel("項目名稱").fill("表參道商店街");
  await afternoon.getByRole("button", { name: "新增", exact: true }).click();
  await saved(page);
  await expect(afternoon.getByTestId("item-title")).toHaveText(["嚴島神社", "表參道商店街"]);

  // 傍晚也一樣。
  const evening = dayPanel(page).getByTestId("period-evening");
  await evening.getByRole("button", { name: "新增項目到傍晚" }).click();
  await evening.getByLabel("項目名稱").fill("牡蠣晚餐");
  await evening.getByRole("button", { name: "新增", exact: true }).click();
  await saved(page);
  await expect(evening.getByTestId("item-title")).toHaveText(["牡蠣晚餐"]);
  await afternoon.scrollIntoViewIfNeeded();
  await evidence(page, "每日畫面：項目新增到按下的那個時段");
});

test("未排入：貼上連結或文字由 AI 分析，彈出視窗確認後選日子與時間加入；沒有 AI 服務時自己填", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("尾道連結");
  await page.getByLabel("出發日期").fill("2027-04-01");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("尾道");
  await page.getByLabel("第 1 個城市的晚數").fill("1");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "每日行程" }).click();

  const tray = page.getByRole("complementary", { name: "未排入" });
  await expect(tray.getByText("貼上任何連結（景點官網、文章、Google 地圖）或一段文字")).toBeVisible();
  const input = tray.getByLabel("要加入的連結或文字");
  await expect(input).toHaveAttribute("placeholder", "貼上連結或景點資訊");
  await input.fill("https://www.google.com/maps/place/Senkoji/@34.4106,133.1977,17z");
  await evidence(page, "每日畫面：未排入可貼任何連結或文字，按「AI 分析」");
  await tray.getByRole("button", { name: "AI 分析" }).click();

  // 測試環境沒有 AI 服務：仍彈出確認視窗，名稱與地點先帶入連結上的資料，由使用者自己補。
  const dialog = page.getByRole("dialog", { name: "確認後加入" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("status")).toContainText("尚未設定 AI 服務");
  await expect(dialog.getByLabel("項目名稱")).toHaveValue("Senkoji");
  await expect(dialog.getByLabel("地點")).toHaveValue("https://www.google.com/maps/place/Senkoji/@34.4106,133.1977,17z");
  await expect(dialog.getByLabel("排在哪一天")).toHaveValue("unscheduled");

  // 使用者確認：改名稱、選日子與確切時間。
  await dialog.getByLabel("項目名稱").fill("千光寺");
  await dialog.getByLabel("項目說明").fill("山頂的古寺，可搭纜車上山。");
  await dialog.getByLabel("排在哪一天").selectOption({ index: 0 });
  await dialog.getByRole("radio", { name: "鐘點" }).click();
  await dialog.getByLabel("開始時間").fill("10:30");
  await evidence(page, "確認視窗：核對名稱、地點與說明，選要排的日子與時段或確切時間");
  await dialog.getByRole("button", { name: "加入", exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(titles(page)).toContainText(["千光寺"]);
  await expect(dayPanel(page).getByText("10:30")).toBeVisible();
  await expect(input).toHaveValue("");
  await evidence(page, "每日畫面：確認後排進選定的那一天與時間");
});

test("手機寬度：往下捲動時日期列固定在行程分頁列下方", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  await expect(page.getByTestId("day-tab")).toHaveCount(6);

  const nav = page.getByRole("navigation", { name: "選擇日期" });
  await nav.getByTestId("day-tab").nth(2).click();
  await expect(page.getByTestId("day-date")).toHaveText("6/6（六）");

  // 捲到當日最下方，日期列仍在畫面頂端（頂端列 56px＋行程分頁列 44px，緊接在它們下方，#122）。
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await expect.poll(async () => Math.round((await nav.boundingBox())?.y ?? -1)).toBe(100);
  await expect(page.getByRole("navigation", { name: "行程分頁" }).last()).toBeInViewport();
  await expect(nav.getByTestId("day-tab").nth(2)).toBeInViewport();
  await evidence(page, "每日畫面：捲到下方時日期列固定在頂端");

  // 捲在下方時直接換一天。
  await nav.getByTestId("day-tab").nth(3).click();
  await expect(page.getByTestId("day-date")).toHaveText("6/7（日）");
});

test("手機寬度：項目卡片的編輯與刪除直排在左側圖示下方，不佔內文寬度", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  await expect(page.getByTestId("day-tab")).toHaveCount(6);

  const item = dayPanel(page).getByTestId("item").first();
  const title = item.getByTestId("item-title");
  const edit = item.getByRole("button", { name: /^編輯「/ });
  const remove = item.getByRole("button", { name: /^刪除「/ });
  await expect(edit).toBeVisible();

  const [titleBox, editBox, removeBox] = await Promise.all([title.boundingBox(), edit.boundingBox(), remove.boundingBox()]);
  // 按鈕在標題左邊（左欄），上下排列且置中對齊。
  expect(editBox!.x + editBox!.width).toBeLessThanOrEqual(titleBox!.x);
  expect(removeBox!.y).toBeGreaterThanOrEqual(editBox!.y + editBox!.height);
  expect(Math.abs(editBox!.x + editBox!.width / 2 - (removeBox!.x + removeBox!.width / 2))).toBeLessThan(2);
  await evidence(page, "每日畫面：編輯與刪除直排在左側圖示下方");

  // 按鈕照常可用。
  await edit.click();
  await expect(dayPanel(page).getByRole("button", { name: "儲存" })).toBeVisible();
});

test("手機寬度：刪除項目時蓋上「刪除中」的整頁遮罩，完成後自動收起 #116", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("尾道刪除");
  await page.getByLabel("出發日期").fill("2027-04-01");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("尾道");
  await page.getByLabel("第 1 個城市的晚數").fill("1");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "每日行程" }).click();
  await expect(page.getByTestId("day-tab")).toHaveCount(2);

  for (const title of ["千光寺", "尾道拉麵"]) {
    await page.getByRole("button", { name: "下午", exact: true }).click();
    await page.getByLabel("項目名稱").fill(title);
    await page.getByRole("button", { name: "新增", exact: true }).click();
    await expect(titles(page).filter({ hasText: title })).toBeVisible();
    await saved(page);
  }

  // 測試環境刪除很快，先把送出的修改（Server Action）延後回應，才看得到等待中的畫面。
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/days/, async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await held;
    await route.continue();
  });

  page.once("dialog", (dialog) => dialog.accept());
  await dayPanel(page).getByRole("button", { name: "刪除「千光寺」" }).click();
  const overlay = page.getByTestId("busy-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText("刪除「千光寺」中…");
  await evidence(page, "每日畫面：按刪除後蓋上「刪除中」的整頁遮罩");

  release();
  await expect(overlay).toHaveCount(0);
  await expect(titles(page)).toHaveText(["尾道拉麵"]);
  await page.unroute(/\/days/);
  await evidence(page, "每日畫面：刪除完成後遮罩收起，項目已移除");

  // 其他修改（例如新增）不蓋遮罩。
  await page.getByRole("button", { name: "下午", exact: true }).click();
  await page.getByLabel("項目名稱").fill("貓之細道");
  await page.getByRole("button", { name: "新增", exact: true }).click();
  await expect(titles(page).filter({ hasText: "貓之細道" })).toBeVisible();
  await saved(page);
  await expect(page.getByTestId("busy-overlay")).toHaveCount(0);
});

test("手機寬度：交通備註字多時格子自動長高，整段都看得到", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);

  await dayPanel(page).getByTestId("item").first().getByRole("button", { name: /^編輯「/ }).click();
  const form = dayPanel(page).locator("form").filter({ has: page.getByRole("button", { name: "儲存" }) });
  if ((await form.getByLabel("交通備註").count()) === 0) {
    await form.getByRole("button", { name: "加一段交通" }).click();
  }
  const note = form.getByLabel("交通備註");
  await note.fill("短");
  const oneLine = (await note.boundingBox())!.height;

  const long = "從廣島站南口出來後往左走到 4 號公車站，搭往宮島口方向的巴士約 25 分鐘，下車後步行 3 分鐘到渡輪碼頭";
  await note.fill(long);
  await expect.poll(async () => (await note.boundingBox())!.height).toBeGreaterThan(oneLine * 1.8);
  // 內容不需捲動就完整顯示。
  expect(await note.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await note.scrollIntoViewIfNeeded();
  await evidence(page, "每日畫面：交通備註字多時格子自動展開");

  // 按 Enter 不會換行，存的仍是一行。
  await note.press("End");
  await note.press("Enter");
  await expect(note).toHaveValue(long);
  await form.getByRole("button", { name: "儲存" }).click();
  await expect(dayPanel(page).getByText(/宮島口方向的巴士/).first()).toBeVisible();
});
