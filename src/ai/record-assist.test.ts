import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, items, places, quotas, tripMembers, tripPlaces, usageEvents, users } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, addItemDetails, createTrip, fillTripPlace, getTripView, TripRuleError, upsertTripPlace } from "@/trip/core";

import type { AiRequest } from "./claude";
import { assistRecord, checkRecordAssist } from "./record-assist";
import type { RecordAssistModel, RecordAssistOutput } from "./record-assist-model";

// 補記的 AI 整理（#122）：以替身模型與替身地圖服務測試，不呼叫外部服務。

const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 0 };

function fakeModel(answer: (request: AiRequest) => RecordAssistOutput) {
  const requests: AiRequest[] = [];
  const model: RecordAssistModel = {
    async fill(input) {
      requests.push(input);
      return { output: answer(input), usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

const fakePlaces: PlacesProvider = {
  name: "google",
  async searchText(query) {
    return query.toLowerCase().includes("pastéis") ? ["g-pasteis"] : [];
  },
  async getLocation() {
    return { lat: 38.6975, lng: -9.2032 };
  },
};

const answer = (patch: Partial<RecordAssistOutput> = {}): RecordAssistOutput => ({
  title: "貝倫蛋塔老店",
  kind: "meal",
  place: "Pastéis de Belém",
  description: "1837 年開業的蛋塔老店，外帶隊伍走得快。",
  blurb: "葡式蛋塔的始祖",
  area: "貝倫區",
  website: "https://pasteisdebelem.pt",
  ...patch,
});

const BLOG = "https://example.com/blog/lisbon-tarts";

describe("AI 回答整理成草稿", () => {
  it("官網不是網址就不採用；一般網頁的連結留在說明；過長的欄位截斷", () => {
    expect(checkRecordAssist(answer({ website: "pasteisdebelem.pt" }), "好吃").card.website).toBe("");
    expect(checkRecordAssist(answer(), BLOG).description).toBe(`1837 年開業的蛋塔老店，外帶隊伍走得快。\n來源：${BLOG}`);
    expect(checkRecordAssist(answer({ area: "很長".repeat(40) }), "x").card.area).toHaveLength(40);
    expect(checkRecordAssist(answer({ blurb: null, area: null, website: null }), "x").card).toEqual({ blurb: "", area: "", website: "" });
  });
});

describe.skipIf(!testDatabaseUrl)("補記的 AI 整理", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let lisbon: string;
  const owner: Actor = { kind: "user", userId: "ra-owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "ra-editor", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "ra-owner", name: "爸爸", email: "ra-owner@example.com" },
      { id: "ra-editor", name: "媽媽", email: "ra-editor@example.com" },
    ]);
    [{ id: lisbon }] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  async function setup() {
    const tripId = await createTrip(db, "ra-owner", {
      title: "里斯本",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: lisbon, nights: 2 }],
    });
    await db.insert(tripMembers).values({ tripId, userId: "ra-editor", role: "editor" });
    const view = await getTripView(db, tripId);
    return { tripId, dayId: view.segments[0].days[0].variants[0].id };
  }

  it("補記：以城市與短文請 AI 整理，地點經地點服務取得識別碼；不寫入任何資料、記一次 AI 用量", async () => {
    const { tripId, dayId } = await setup();
    const fake = fakeModel(() => answer());
    const draft = await assistRecord(db, { model: fake.model, places: fakePlaces }, owner, tripId, { variantId: dayId, title: "蛋塔" }, "排了二十分鐘，好吃");
    expect(fake.requests[0].request).toContain("城市：里斯本，日期 2027-02-04");
    expect(fake.requests[0].request).toContain("項目名稱：蛋塔");
    expect(fake.requests[0].request).toContain("排了二十分鐘，好吃");
    expect(fake.requests[0].instructions).toContain("不要編造");
    expect(draft).toMatchObject({ title: "貝倫蛋塔老店", kind: "meal", placeName: "貝倫蛋塔老店", card: { blurb: "葡式蛋塔的始祖", area: "貝倫區" } });
    const [place] = await db.select().from(places).where(eq(places.id, draft.placeId!));
    expect(place.providerPlaceId).toBe("g-pasteis");
    expect(await db.select().from(items).where(eq(items.tripId, tripId))).toEqual([]);
    expect(await db.select().from(tripPlaces).where(eq(tripPlaces.tripId, tripId))).toEqual([]);
    const calls = await db.select().from(aiCalls).where(eq(aiCalls.tripId, tripId));
    expect(calls.map((c) => c.feature)).toEqual(["record_assist"]);
  });

  it("既有項目已有地點就沿用，不另外查詢", async () => {
    const { tripId, dayId } = await setup();
    const [{ id: tower }] = await db.insert(places).values({ kind: "sight", name: "貝倫塔" }).returning();
    const itemId = await addItem(db, tripId, "ra-owner", { variantId: dayId, kind: "sight", title: "貝倫塔", placeId: tower, source: "user" });
    const fake = fakeModel(() => answer({ title: "貝倫塔", kind: "sight", place: "Torre de Belém" }));
    const draft = await assistRecord(db, { model: fake.model, places: fakePlaces }, owner, tripId, { itemId }, BLOG);
    expect(draft.placeId).toBe(tower);
    expect(fake.requests[0].request).toContain("項目原本的地點：貝倫塔");
    expect(fake.requests[0].request).toContain("使用者寫的網頁連結：");
  });

  it("同行編輯者不能用 AI；空白內容被拒絕", async () => {
    const { tripId, dayId } = await setup();
    const fake = fakeModel(() => answer());
    await expect(assistRecord(db, { model: fake.model, places: null }, editor, tripId, { variantId: dayId }, "好吃")).rejects.toBeInstanceOf(PermissionError);
    await expect(assistRecord(db, { model: fake.model, places: null }, owner, tripId, { variantId: dayId }, "  ")).rejects.toThrow("請先寫幾句話或貼上網址");
    expect(fake.requests).toEqual([]);
  });

  it("確認後：說明空著就填入、已有說明就接在後面；地點只在項目沒有地點時設定", async () => {
    const { tripId, dayId } = await setup();
    const [{ id: tower }, { id: other }] = await db
      .insert(places)
      .values([
        { kind: "sight", name: "貝倫塔" },
        { kind: "sight", name: "別的地方" },
      ])
      .returning();
    const plain = await addItem(db, tripId, "ra-owner", { variantId: dayId, kind: "sight", title: "貝倫塔", source: "user" });
    const described = await addItem(db, tripId, "ra-owner", { variantId: dayId, kind: "sight", title: "塔", description: "看夕陽", placeId: tower, source: "user" });
    await addItemDetails(db, tripId, "ra-owner", plain, { placeId: tower, description: "十六世紀的守望塔。" });
    await addItemDetails(db, tripId, "ra-owner", described, { placeId: other, description: "十六世紀的守望塔。" });
    expect(await addItemDetails(db, tripId, "ra-owner", described, { placeId: other, description: "十六世紀的守望塔。" })).toBe(false);
    const rows = await db.select().from(items).where(eq(items.tripId, tripId));
    expect(rows.find((r) => r.id === plain)).toMatchObject({ placeId: tower, description: "十六世紀的守望塔。" });
    expect(rows.find((r) => r.id === described)).toMatchObject({ placeId: tower, description: "看夕陽\n\n十六世紀的守望塔。" });
  });

  it("景點卡只補空白欄位，不覆蓋已寫好的內容；還沒有卡時建立一張", async () => {
    const { tripId } = await setup();
    const [{ id: tower }, { id: tart }] = await db
      .insert(places)
      .values([
        { kind: "sight", name: "貝倫塔" },
        { kind: "restaurant", name: "蛋塔店" },
      ])
      .returning();
    await upsertTripPlace(db, tripId, { placeId: tower, blurb: "自己寫的簡介", source: "user" });
    expect(await fillTripPlace(db, tripId, tower, { blurb: "AI 的簡介", area: "貝倫區", website: "" })).toEqual(["area"]);
    expect(await fillTripPlace(db, tripId, tart, { blurb: "蛋塔始祖", area: null, website: "https://pasteisdebelem.pt" })).toEqual(["blurb", "website"]);
    await expect(fillTripPlace(db, tripId, tart, { website: "javascript:alert(1)" })).rejects.toBeInstanceOf(TripRuleError);
    const cards = await db.select().from(tripPlaces).where(eq(tripPlaces.tripId, tripId));
    expect(cards.find((c) => c.placeId === tower)).toMatchObject({ blurb: "自己寫的簡介", area: "貝倫區", source: "user" });
    expect(cards.find((c) => c.placeId === tart)).toMatchObject({ blurb: "蛋塔始祖", website: "https://pasteisdebelem.pt", source: "ai" });
  });
});
