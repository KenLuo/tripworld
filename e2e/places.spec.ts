import { expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";

import { createDb } from "../src/db/client";
import { lodgingAdvice, places } from "../src/db/schema";
import { getTripView } from "../src/trip/core";
import { e2eDatabaseUrl } from "./env";
import { evidence } from "./evidence";

// T11 景點卡與 T15 住宿建議（畫面部分）：在每日畫面原頁面打開並寫景點卡（含官網）、資料取得日期；
// 住宿建議選一家加入行程；沒有設定 AI 時說明原因。

async function newTrip(page: Page, title: string) {
  await page.goto("/trips/new");
  await page.getByRole("tab", { name: "我自己安排" }).click();
  await page.getByLabel("行程名稱").fill(title);
  await page.getByLabel("出發日期").fill("2027-02-03");
  await page.getByLabel("第 1 個城市", { exact: true }).fill("里斯本");
  await page.getByLabel("第 1 個城市的晚數").fill("3");
  await page.getByRole("button", { name: "建立行程" }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

test("每日畫面：在原頁面打開景點卡並撰寫，官網與內文網址可以點；景點頁看得到同一張卡", async ({ page }) => {
  await newTrip(page, "景點卡測試");

  await page.getByRole("link", { name: "每日行程" }).click();
  const day = page.getByRole("region", { name: "當日行程" });
  await day.getByRole("button", { name: "上午", exact: true }).click();
  await day.getByLabel("項目名稱").fill("貝倫塔");
  await day.getByLabel("地點").fill("貝倫塔");
  await day.getByRole("button", { name: "新增", exact: true }).click();
  await expect(day.getByTestId("item-title").filter({ hasText: "貝倫塔" })).toBeVisible();

  // 點景點卡：在原頁面打開，不換頁
  const url = page.url();
  await day.getByRole("button", { name: "看「貝倫塔」的景點卡" }).click();
  const dialog = page.getByTestId("place-card-dialog");
  const card = dialog.getByRole("article", { name: "貝倫塔" });
  await expect(card).toContainText("還沒有景點卡");
  expect(page.url()).toBe(url);
  // 只留「地圖」連結，不再有「實景照片」按鈕（#86）
  await expect(card.getByRole("link", { name: "地圖" })).toHaveAttribute("href", /google\.com\/maps/);
  await expect(card.getByRole("link", { name: "實景照片" })).toHaveCount(0);
  await evidence(page, "景點卡：只留「地圖」連結，「實景照片」按鈕已拿掉");

  await card.getByRole("button", { name: "編輯「貝倫塔」的景點卡" }).click();
  await card.getByLabel("一句話簡介").fill("大航海時代的河口堡壘");
  await card.getByRole("checkbox", { name: "必訪" }).check();
  await card.getByRole("button", { name: "加一段" }).click();
  await card.getByLabel("第 1 段標題").fill("買票");
  await card.getByLabel("第 1 段內容").fill("線上購票 https://www.museusemonumentos.pt/ 可以省排隊。");
  await card.getByLabel("門票").fill("成人 €8");
  await card.getByLabel("開放時間").fill("10:00–18:30，週一休");
  await card.getByLabel("官方網站").fill("https://www.torrebelem.gov.pt/");
  await card.getByRole("button", { name: "儲存" }).click();
  await expect(card).toContainText("大航海時代的河口堡壘");
  await expect(card.getByTestId("place-website")).toHaveAttribute("href", "https://www.torrebelem.gov.pt/");
  await expect(card.getByRole("link", { name: "https://www.museusemonumentos.pt/" })).toHaveAttribute("target", "_blank");
  await expect(card.getByTestId("info-fetched-at")).toContainText("自己填寫");
  await dialog.getByRole("button", { name: "關閉景點卡" }).click();
  await expect(dialog).toHaveCount(0);

  // 景點頁看得到同一張卡；篩選
  await page.getByRole("link", { name: "景點與住宿" }).click();
  const placeCard = page.getByRole("main").getByRole("article", { name: "貝倫塔" });
  await expect(placeCard).toContainText("必訪");
  await expect(placeCard.getByTestId("place-website")).toBeVisible();
  await page.getByRole("radio", { name: "還沒有" }).click();
  await expect(page.getByRole("main").getByRole("article", { name: "貝倫塔" })).toHaveCount(0);
  await page.getByRole("radio", { name: "全部" }).click();

  // 住宿建議：沒有設定 AI 時說明原因
  const lodging = page.getByRole("article", { name: "里斯本的住宿" });
  await expect(lodging).toContainText("還沒有住宿建議");
  await lodging.getByRole("button", { name: "請 AI 建議住宿" }).click();
  await lodging.getByRole("button", { name: "請 AI 建議" }).click();
  await expect(lodging.getByRole("alert")).toContainText("尚未設定 AI 服務");
});

test("住宿建議：選一家加入行程，入住當天出現入住項目，不能重複加入", async ({ page }) => {
  const tripId = await newTrip(page, "住宿測試");

  // 以固定的住宿建議代替 AI 的結果。
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  try {
    const db = createDb(pool);
    const view = await getTripView(db, tripId);
    const [hotel] = await db.insert(places).values({ kind: "hotel", name: "Lisbon Story Guesthouse" }).returning();
    await db.insert(lodgingAdvice).values({
      tripId,
      segmentId: view.segments[0].id,
      content: {
        summary: "住老城區，走路就能到大部分景點。",
        areas: [{ name: "拜沙區", why: "平坦、近地鐵", caveat: "" }],
        hotels: [
          { placeId: hotel.id, name: "Lisbon Story Guesthouse", area: "拜沙區", why: "近羅西歐廣場", priceBand: "mid", distanceNote: "到羅西歐廣場步行 3 分鐘" },
        ],
      },
    });
  } finally {
    await pool.end();
  }

  await page.getByRole("link", { name: "景點與住宿" }).click();
  const lodging = page.getByRole("article", { name: "里斯本的住宿" });
  page.once("dialog", (dialog) => dialog.accept());
  await lodging.getByRole("button", { name: "選這家，加入行程" }).click();
  await expect(lodging.getByTestId("hotel-feedback")).toContainText("已把「Lisbon Story Guesthouse」加入");
  await expect(lodging).toContainText("已加入行程");
  await expect(lodging.getByRole("button", { name: "選這家，加入行程" })).toHaveCount(0);

  await page.getByRole("link", { name: "每日行程" }).click();
  const day = page.getByRole("region", { name: "當日行程" });
  await expect(day.getByTestId("period-evening").getByTestId("item-title")).toHaveText(["入住 Lisbon Story Guesthouse"]);
});
