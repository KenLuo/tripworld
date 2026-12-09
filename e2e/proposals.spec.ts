import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Pool } from "pg";

import { createDb } from "../src/db/client";
import { users } from "../src/db/schema";
import { createProposal } from "../src/proposals/engine";
import { getTripView } from "../src/trip/core";
import { e2eDatabaseUrl } from "./env";
import { expectCleanLoad } from "./hydration";

// 里程碑一 T12 的驗收（畫面部分）：以固定的假提案（不依賴 AI）採用其中幾項，再整批還原。

const segmentNights = (page: Page) => page.getByRole("region", { name: "城市段" }).getByTestId("segment-nights");

test("提案：看差異、只採用部分項目、整批還原", async ({ page, browser }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("提案測試");
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("5");
  await page.getByRole("button", { name: "加一個城市" }).click();
  await page.getByLabel("第 2 個城市", { exact: true }).fill("波多");
  await page.getByLabel("第 2 個城市的晚數").fill("4");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  const tripId = page.url().split("/").pop()!;

  // 以提案引擎建立一份固定的假提案（就像 AI 產出的結果）。
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  try {
    const db = createDb(pool);
    const [owner] = await db.select().from(users).where(eq(users.email, "e2e-owner@example.com"));
    const view = await getTripView(db, tripId);
    const day = view.segments[0].days[1].variants.find((v) => v.isPrimary)!;
    await createProposal(db, { kind: "user", userId: owner.id, isAdmin: true }, tripId, {
      scope: "day",
      prompt: "里斯本多待一天，加上貝倫區",
      summary: "里斯本多一晚，第二天去貝倫區",
      operations: [
        { op: "update_segment", segmentId: view.segments[0].id, changes: { nights: 6 } },
        { op: "add_item", variantId: day.id, item: { kind: "sight", title: "貝倫塔", time: { type: "slot", slot: "morning" } } },
        { op: "add_item", variantId: day.id, item: { kind: "meal", title: "百年蛋塔", time: { type: "slot", slot: "lunch" } } },
      ],
    });
  } finally {
    await pool.end();
  }

  // 直接打開提案頁：建立時間以行程時區、固定格式顯示，沒有 hydration 錯誤
  await expectCleanLoad(browser, `/trips/${tripId}/proposals`, async (list) => {
    await expect(list.getByTestId("pending-proposal")).toContainText(/待決定・\d{1,2}\/\d{1,2} \d{2}:\d{2}・/);
  });

  await page.getByRole("link", { name: "AI 提案" }).click();
  const proposal = page.getByTestId("pending-proposal");
  await expect(proposal.getByTestId("change-text")).toHaveText([
    "調整「里斯本」的晚數",
    "在 2/4（里斯本） 新增 上午 「貝倫塔」",
    "在 2/4（里斯本） 新增 午餐 「百年蛋塔」",
  ]);
  await expect(proposal).toContainText("5 晚 → 6 晚");

  // 不要百年蛋塔
  await proposal.getByLabel("採用第 3 項").uncheck();
  await proposal.getByRole("button", { name: "採用勾選的 2 項" }).click();

  // 採用後跳到第一個有變動的日子，AI 新排的項目有標示
  await expect(page).toHaveURL(/\/days\?day=2027-02-04$/);
  const day = page.getByRole("region", { name: "當日行程" });
  await expect(day.getByTestId("day-date")).toContainText("2/4");
  await expect(day.getByTestId("item-title")).toHaveText(["貝倫塔"]);
  await expect(day.getByTestId("item")).toHaveAttribute("data-changed", "true");
  await expect(day.getByTestId("item-changed")).toHaveText("AI 新排");
  await expect(page.getByRole("navigation", { name: "選擇日期" }).getByTestId("day-changed")).toHaveCount(1);
  await day.getByRole("button", { name: "清除標示" }).click();
  await expect(day.getByTestId("item-changed")).toHaveCount(0);

  await page.getByRole("link", { name: "AI 提案" }).click();
  await expect(page.getByTestId("decided-proposal")).toContainText("部分採用");
  await page.getByRole("link", { name: "城市與天數" }).click();
  await expect(segmentNights(page)).toHaveText(["6 晚", "4 晚"]);

  // 整批還原
  await page.getByRole("link", { name: "AI 提案" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("decided-proposal").getByRole("button", { name: "整批還原" }).click();
  await expect(page.getByTestId("proposal-feedback")).toHaveText("已整批還原");
  await page.getByRole("link", { name: "城市與天數" }).click();
  await expect(segmentNights(page)).toHaveText(["5 晚", "4 晚"]);
});

test("AI 骨架提案：沒有設定 AI 服務時說明原因，不建立提案", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("AI 測試");
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("雅典");
  await page.getByLabel("第 1 個城市的晚數").fill("4");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await expect(page.getByLabel("AI 提案的總晚數")).toHaveValue("4");
  await page.getByRole("button", { name: "請 AI 提案" }).click();
  await expect(page.getByText("尚未設定 AI 服務")).toBeVisible();
});
