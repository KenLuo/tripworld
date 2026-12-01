import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Pool } from "pg";

import { toContent } from "../src/ai/draft";
import { createDb } from "../src/db/client";
import { tripDrafts, tripDraftVersions, users } from "../src/db/schema";
import { e2eDatabaseUrl } from "./env";

// 建立行程的 AI 草案（畫面部分）：以固定的假草案（不依賴 AI）勾選、增減後建立行程。

test("AI 草案：沒有設定 AI 服務時說明原因", async ({ page }) => {
  await page.goto("/trips/new");
  await expect(page.getByRole("tab", { name: "AI 幫我擬草案" })).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("想去哪裡").fill("葡萄牙");
  await page.getByRole("radio", { name: "已經確定" }).click();
  await page.getByLabel("出發日").fill("2027-02-03");
  await page.getByLabel("總晚數").fill("9");
  await page.getByRole("button", { name: "請 AI 擬草案" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("尚未設定 AI 服務");
});

test("AI 草案：勾選、自己加景點、調整晚數後建立行程，景點放進未排入", async ({ page }) => {
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  let draftId: string;
  try {
    const db = createDb(pool);
    const [owner] = await db.select().from(users).where(eq(users.email, "e2e-owner@example.com"));
    const content = toContent({
      title: "葡萄牙慢旅",
      summary: "里斯本與波多，慢慢走",
      period: { startDate: "2027-02-03", nights: 9, reason: "二月人少、氣候溫和" },
      cities: [
        {
          city: "里斯本",
          nights: 5,
          reason: "老城與貝倫區",
          arrival: null,
          sights: [
            { name: "貝倫塔", why: "大航海時代的地標" },
            { name: "百年蛋塔", why: "貝倫的老店" },
          ],
        },
        {
          city: "波多",
          nights: 4,
          reason: "河岸與酒窖",
          arrival: { mode: "train", note: "火車約 3 小時" },
          sights: [{ name: "萊羅書店", why: "百年書店" }],
        },
      ],
    });
    const [row] = await db.insert(tripDrafts).values({ userId: owner.id, input: { destination: "葡萄牙", dates: { mode: "fixed", startDate: "2027-02-03", nights: 9 } }, content }).returning();
    await db.insert(tripDraftVersions).values({ draftId: row.id, version: 1, content });
    draftId = row.id;
  } finally {
    await pool.end();
  }

  await page.goto(`/trips/drafts/${draftId}`);
  await expect(page.getByTestId("draft-period")).toContainText("共 9 晚");
  const lisbon = page.getByRole("region", { name: "里斯本" });
  await lisbon.getByLabel("想去 百年蛋塔").uncheck();
  await page.getByRole("region", { name: "波多" }).getByLabel("在波多加一個地方").fill("法朵之家");
  await page.getByRole("region", { name: "波多" }).getByRole("button", { name: "加入" }).click();
  await page.getByRole("button", { name: "波多 多一晚" }).click();
  await expect(page.getByTestId("draft-period")).toContainText("共 10 晚");
  await expect(page.getByText("已自動儲存")).toBeVisible();

  await page.getByRole("button", { name: "用這個草案建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("region", { name: "城市段" }).getByTestId("segment-nights")).toHaveText(["5 晚", "5 晚"]);
  await page.getByRole("link", { name: "每日行程" }).click();
  const unscheduled = page.getByTestId("unscheduled");
  await expect(unscheduled).toContainText("貝倫塔");
  await expect(unscheduled).toContainText("萊羅書店");
  await expect(unscheduled).toContainText("法朵之家");
  await expect(unscheduled).not.toContainText("百年蛋塔");
});

test("卡片的問 AI：沒有設定 AI 服務時說明原因", async ({ page }) => {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill("諮詢測試");
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("3");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "每日行程" }).click();
  await page.getByRole("button", { name: "先記下一個想去的地方" }).click();
  await page.getByLabel("項目名稱").fill("貝倫塔");
  await page.getByRole("button", { name: "加入暫存區" }).click();
  await page.getByRole("button", { name: "問 AI 怎麼安排「貝倫塔」" }).click();
  await page.getByLabel("想怎麼調整「貝倫塔」").fill("排在第二天上午");
  await page.getByRole("button", { name: "請 AI 建議" }).click();
  await expect(page.getByRole("form", { name: "問 AI：貝倫塔" }).getByRole("alert")).toContainText("尚未設定 AI 服務");
});
