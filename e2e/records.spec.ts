import { expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";

import { E2E_FAMILY_EMAIL, E2E_FAMILY_STORAGE, e2eDatabaseUrl } from "./env";
import { evidence } from "./evidence";

// 里程碑三 T26：在閱覽頁打卡、寫短文、選擇一的實際地點、補記計畫外的項目；
// 兩個帳號各自記錄都看得到、不互相覆蓋；每日畫面也看得到記錄。
// 用廣島範例行程，結束時清掉這次的記錄，不影響其他測試。

const view = (page: Page) => page.getByTestId("travel-view");
const choiceItem = (page: Page) => view(page).getByTestId("travel-item").filter({ hasText: "廣島城與縮景園二擇一" });

test("旅途記錄：擁有者與家人各自打卡、寫短文，補記計畫外項目，每日畫面看得到", async ({ page, browser }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  try {
    // 擁有者把家人加為同行編輯者
    await page.goto(`/trips/${tripId}`);
    const memberForm = page.locator("form").filter({ has: page.getByLabel("成員信箱") });
    await memberForm.getByLabel("成員信箱").fill(E2E_FAMILY_EMAIL);
    await memberForm.getByRole("button", { name: "加入", exact: true }).click();
    await expect(page.getByText(`已加入 ${E2E_FAMILY_EMAIL}`)).toBeVisible();

    // 擁有者：擇一選縮景園（按一下就送出），再寫一段短文
    await page.goto(`/trips/${tripId}/view?day=2026-06-06`);
    const item = choiceItem(page);
    await item.getByRole("group", { name: "實際去了哪裡" }).getByRole("button", { name: "縮景園" }).click();
    await expect(item.getByTestId("record-line")).toHaveCount(1);
    await expect(item.getByTestId("record-line")).toContainText("測試擁有者");
    await expect(item.getByTestId("record-line")).toContainText("去了縮景園");
    await expect(item.getByTestId("record-status")).toHaveText("照計畫");
    await item.getByRole("button", { name: "寫短文" }).click();
    // 補記的 AI 整理（#122）：擁有者才有，按鈕在寫了內容後才能按
    await expect(item.getByRole("button", { name: "AI 整理" })).toBeDisabled();
    await item.getByRole("textbox", { name: "短文" }).fill("庭園的楓葉很美");
    await expect(item.getByRole("button", { name: "AI 整理" })).toBeEnabled();
    await item.getByRole("button", { name: "送出短文" }).click();
    await expect(item.getByTestId("record-line")).toHaveCount(2);

    // 家人用自己的帳號：改成「有變動」、寫短文，看得到擁有者的記錄但不能修改
    const familyContext = await browser.newContext({ storageState: E2E_FAMILY_STORAGE });
    const family = await familyContext.newPage();
    await family.goto(`/trips/${tripId}/view?day=2026-06-06`);
    const familyItem = choiceItem(family);
    await expect(familyItem.getByTestId("record-line")).toHaveCount(2);
    await familyItem.getByRole("group", { name: "打卡" }).getByRole("button", { name: "有變動" }).click();
    await expect(familyItem.getByTestId("record-status")).toHaveText("有變動");
    await familyItem.getByRole("button", { name: "寫短文" }).click();
    await familyItem.getByRole("textbox", { name: "短文" }).fill("爸爸走太快");
    await expect(familyItem.getByRole("button", { name: "AI 整理" })).toHaveCount(0);
    await familyItem.getByRole("button", { name: "送出短文" }).click();
    await expect(familyItem.getByTestId("record-line")).toHaveCount(4);
    // 只有自己的記錄可以修改
    await expect(familyItem.getByRole("button", { name: "修改" })).toHaveCount(2);

    // 家人補記計畫外的項目：「補記」按鈕在各時段標題旁（#124），補記的項目歸在那個時段
    const afternoon = view(family).locator('[data-testid="travel-period"][data-period="afternoon"]');
    await expect(view(family).getByTestId("add-unplanned")).toHaveCount(5);
    await afternoon.getByRole("button", { name: "在下午補記計畫外的項目" }).click();
    const form = afternoon.getByRole("form", { name: "補記計畫外的項目" });
    await expect(form).toContainText("補記計畫外的項目（下午）");
    await form.getByLabel("名稱").fill("路邊的紅葉饅頭");
    await form.getByLabel("短文").fill("現烤的最好吃");
    await evidence(family, "閱覽頁：在「下午」標題旁按「補記」，表單標示補記到下午");
    await form.getByRole("button", { name: "補記" }).click();
    const unplanned = afternoon.getByTestId("travel-item").filter({ hasText: "路邊的紅葉饅頭" });
    await expect(unplanned.getByTestId("record-status")).toHaveText("計畫外");
    await expect(unplanned.getByTestId("record-line")).toContainText("現烤的最好吃");
    await unplanned.scrollIntoViewIfNeeded();
    await evidence(family, "閱覽頁：補記的項目出現在下午時段，可以「刪除這個補記」");

    // 補記錯了可以整個刪掉（#124）：再補一筆到晚上，刪除後就不見了
    const night = view(family).locator('[data-testid="travel-period"][data-period="night"]');
    await night.getByRole("button", { name: "在晚上補記計畫外的項目" }).click();
    const nightForm = night.getByRole("form", { name: "補記計畫外的項目" });
    await nightForm.getByLabel("名稱").fill("補錯的居酒屋");
    await nightForm.getByRole("button", { name: "補記" }).click();
    const mistaken = night.getByTestId("travel-item").filter({ hasText: "補錯的居酒屋" });
    await expect(mistaken.getByTestId("record-status")).toHaveText("計畫外");
    // 原本行程的項目沒有這個按鈕
    await expect(familyItem.getByTestId("remove-unplanned")).toHaveCount(0);
    family.once("dialog", (dialog) => void dialog.accept());
    await mistaken.getByRole("button", { name: "刪除這個補記" }).click();
    await expect(view(family).getByTestId("travel-item").filter({ hasText: "補錯的居酒屋" })).toHaveCount(0);
    await expect(unplanned).toBeVisible();
    await evidence(family, "閱覽頁：按「刪除這個補記」後，補錯的項目已刪除");
    await familyContext.close();

    // 擁有者重新整理：兩個人的記錄都在，擁有者可以刪家人的記錄
    await page.reload();
    await expect(item.getByTestId("record-line")).toHaveCount(4);
    await expect(item.getByTestId("record-line").filter({ hasText: "測試家人" })).toHaveCount(2);
    await expect(item.getByRole("button", { name: "刪除" })).toHaveCount(4);
    await expect(view(page).getByTestId("travel-item").filter({ hasText: "路邊的紅葉饅頭" })).toBeVisible();

    // #64：記錄上的「刪除」「修改」手機上按得到（觸控範圍至少 44px 高、字不小於 14px），按下就刪得掉
    const noteLine = item.getByTestId("record-line").filter({ hasText: "庭園的楓葉很美" });
    const deleteButton = noteLine.getByRole("button", { name: "刪除" });
    await deleteButton.scrollIntoViewIfNeeded();
    for (const button of [deleteButton, noteLine.getByRole("button", { name: "修改" })]) {
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      const fontSize = await button.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(fontSize).toBeGreaterThanOrEqual(14);
    }
    const titleSize = await item.getByTestId("travel-item-title").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(titleSize).toBeGreaterThanOrEqual(18);
    await evidence(page, "閱覽頁：字放大，記錄上的「修改」「刪除」按鈕加大");
    page.once("dialog", (dialog) => void dialog.accept());
    await deleteButton.click();
    await expect(item.getByTestId("record-line")).toHaveCount(3);
    await expect(item.getByTestId("record-line").filter({ hasText: "庭園的楓葉很美" })).toHaveCount(0);
    await evidence(page, "閱覽頁：按「刪除」後，短文記錄已刪除");

    // 每日畫面也看得到狀態與短文
    await page.goto(`/trips/${tripId}/days?day=2026-06-06`);
    const dayItem = page.getByTestId("item").filter({ hasText: "廣島城與縮景園二擇一" }).first();
    await expect(dayItem.getByTestId("record-status")).toHaveText("有變動");
    await expect(dayItem.getByTestId("day-records")).toContainText("測試家人：爸爸走太快");
  } finally {
    // 清掉這次的記錄、補記的項目與成員，範例行程回到原樣。
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("delete from item_record where trip_id = $1", [tripId]);
    await pool.query("delete from item where trip_id = $1 and title in ('路邊的紅葉饅頭', '補錯的居酒屋')", [tripId]);
    await pool.query(
      "delete from trip_member where trip_id = $1 and user_id = (select id from \"user\" where email = $2)",
      [tripId, E2E_FAMILY_EMAIL],
    );
    await pool.end();
  }
});

test("打卡按鈕：按過的狀態再按一下就取消，有短文的只清掉狀態 #63", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];

  try {
    await page.goto(`/trips/${tripId}/view?day=2026-06-06`);
    const item = choiceItem(page);
    const checkIn = item.getByRole("group", { name: "打卡" });
    const asPlanned = checkIn.getByRole("button", { name: "照計畫" });

    // 按一下：記成照計畫，按鈕顯示為已按下
    await asPlanned.click();
    await expect(item.getByTestId("record-line")).toHaveCount(1);
    await expect(item.getByTestId("record-status")).toHaveText("照計畫");
    await expect(asPlanned).toHaveAttribute("aria-pressed", "true");
    await evidence(page, "閱覽頁：按下照計畫，按鈕呈按下狀態");

    // 再按一下：取消，不會多一筆
    await asPlanned.click();
    await expect(item.getByTestId("record-line")).toHaveCount(0);
    await expect(item.getByTestId("record-status")).toHaveCount(0);
    await expect(asPlanned).toHaveAttribute("aria-pressed", "false");
    await evidence(page, "閱覽頁：再按一次照計畫就取消");

    // 換成其他狀態時照常記錄；再按同一個狀態取消後，回到前一個狀態
    await asPlanned.click();
    await expect(item.getByTestId("record-line")).toHaveCount(1);
    await checkIn.getByRole("button", { name: "跳過" }).click();
    await expect(item.getByTestId("record-status")).toHaveText("跳過");
    await expect(item.getByTestId("record-line")).toHaveCount(2);
    await checkIn.getByRole("button", { name: "跳過" }).click();
    await expect(item.getByTestId("record-line")).toHaveCount(1);
    await expect(item.getByTestId("record-status")).toHaveText("照計畫");
    await expect(asPlanned).toHaveAttribute("aria-pressed", "true");

    // 已加上短文的記錄：取消只清掉狀態，短文保留
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("update item_record set note = '天氣很好' where trip_id = $1", [tripId]);
    await pool.end();
    await page.reload();
    await expect(item.getByTestId("record-line")).toContainText("天氣很好");
    await asPlanned.click();
    await expect(item.getByTestId("record-status")).toHaveCount(0);
    await expect(item.getByTestId("record-line")).toHaveCount(1);
    await expect(item.getByTestId("record-line")).toContainText("天氣很好");
    await evidence(page, "閱覽頁：有短文的記錄取消照計畫後短文保留");
  } finally {
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("delete from item_record where trip_id = $1", [tripId]);
    await pool.end();
  }
});

test("補記的短文有長網址時在手機上折行、可以點，不會撐出畫面 #125", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: /加入範例行程/ }).click();
  await expect(page.getByText(/已加入|已經在你的列表/)).toBeVisible();
  await page.getByRole("link", { name: /廣島散步/ }).click();
  await expect(page).toHaveURL(/\/days(\?|$)/);
  const tripId = new URL(page.url()).pathname.split("/")[2];
  const url =
    "https://www.google.com/maps/place/%E5%BB%A3%E5%B3%B6%E7%87%92%E5%B1%8B%E5%8F%B0/@34.3915,132.4596,17z/data=!3m1!4b1!4m6!3m5!1s0x355a99a0c1234567:0x89abcdef01234567";
  // 頁面超出畫面寬度的量（大於 0 表示可以左右捲動，也就是跑版）
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  try {
    await page.goto(`/trips/${tripId}/view?day=2026-06-06`);
    await view(page).getByTestId("add-unplanned").click();
    const form = view(page).getByRole("form", { name: "補記計畫外的項目" });
    await form.getByLabel("名稱").fill("巷口的燒肉店");
    await form.getByLabel("短文").fill(`朋友推薦的店 ${url} 下次還要來`);
    await form.getByRole("button", { name: "補記" }).click();
    const unplanned = view(page).getByTestId("travel-item").filter({ hasText: "巷口的燒肉店" });
    const line = unplanned.getByTestId("record-line");
    await expect(line).toContainText("下次還要來");

    // 網址變成可以點的連結，整行在畫面寬度內，頁面不會左右捲動
    const link = line.getByRole("link", { name: url });
    await expect(link).toHaveAttribute("href", url);
    await link.scrollIntoViewIfNeeded();
    const width = page.viewportSize()?.width ?? 0;
    const box = await line.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await evidence(page, "閱覽頁：補記短文裡的長網址在卡片內折行，可以點");

    // 每日畫面的記錄也一樣
    await page.goto(`/trips/${tripId}/days?day=2026-06-06`);
    const dayRecords = page.getByTestId("item").filter({ hasText: "巷口的燒肉店" }).first().getByTestId("day-records");
    await expect(dayRecords.getByRole("link", { name: url })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
  } finally {
    const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
    await pool.query("delete from item_record where trip_id = $1", [tripId]);
    await pool.query("delete from item where trip_id = $1 and title = '巷口的燒肉店'", [tripId]);
    await pool.end();
  }
});
