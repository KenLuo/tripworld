import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, quotas, tripMembers, usageEvents, users } from "@/db/schema";
import { acceptProposal, listProposals } from "@/proposals/engine";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, createTrip, getTripView, upsertTripPlace } from "@/trip/core";
import { getTripPlaceCards } from "@/trip/read";

import { getLodgingAdvice, requestLodgingAdvice, requestPlaceCards } from "./cards";
import type { CardsModel, CardsOutput, LodgingOutput } from "./cards-model";
import type { AiRequest } from "./claude";
import { AiUnavailableError } from "./claude";
import { costUsd } from "./pricing";
import { tripAiUsage } from "./usage";

// 以替身模型測試，不呼叫 AI 也不上網搜尋。
const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 2000, outputTokens: 3000, cacheWriteTokens: 0, cacheReadTokens: 0, webSearches: 3 };

function fakeModel(cards: CardsOutput[], lodging: LodgingOutput[] = []) {
  const requests: AiRequest[] = [];
  const model: CardsModel = {
    async writeCards(input) {
      requests.push(input);
      const next = cards.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
    async adviseLodging(input) {
      requests.push(input);
      const next = lodging.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

const card = (placeId: string, patch: Partial<CardsOutput["cards"][number]> = {}): CardsOutput["cards"][number] => ({
  placeId,
  area: "貝倫區",
  isMustSee: true,
  blurb: "大航海時代的河口堡壘",
  sections: [{ label: "看點", body: "曼努埃爾式的雕飾與河景。" }],
  tips: ["早上開門時人最少"],
  ticketInfo: "成人 €8",
  hoursInfo: "10:00–18:30，週一休",
  website: "https://www.torrebelem.gov.pt/",
  ...patch,
});

describe.skipIf(!testDatabaseUrl)("AI 景點卡與住宿建議", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "editor", isAdmin: false };
  let lisbon: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "editor", name: "家人", email: "editor@example.com" },
    ]);
    [{ id: lisbon }] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  const trip = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: lisbon, nights: 3 }],
    });
    await db.insert(tripMembers).values({ tripId, userId: "editor", role: "editor" });
    const view = await getTripView(db, tripId);
    const day = view.segments[0].days[1].variants[0].id;
    const [tower, tart, fado] = await db
      .insert(places)
      .values([
        { kind: "sight", name: "貝倫塔" },
        { kind: "restaurant", name: "百年蛋塔" },
        { kind: "activity", name: "法朵之家" },
      ])
      .returning();
    await addItem(db, tripId, "owner", { kind: "sight", title: "貝倫塔", placeId: tower.id, variantId: day, source: "user" });
    await addItem(db, tripId, "owner", { kind: "meal", title: "百年蛋塔", placeId: tart.id, variantId: day, source: "user" });
    await addItem(db, tripId, "owner", { kind: "activity", title: "法朵之家", placeId: fado.id, source: "user" });
    // 法朵之家已經有景點卡（使用者寫的）
    await upsertTripPlace(db, tripId, { placeId: fado.id, blurb: "聽法朵", source: "user" });
    return { tripId, tower: tower.id, tart: tart.id, fado: fado.id, segmentId: view.segments[0].id };
  };

  it("為還沒有景點卡的地點寫卡：門票與時間附取得日期；結果是提案，採用後出現在景點頁", async () => {
    const { tripId, tower, tart, fado } = await trip();
    const now = new Date("2026-12-01T08:00:00Z");
    const fake = fakeModel([{ cards: [card(tower), card(tart, { area: "貝倫區", isMustSee: false, ticketInfo: null, hoursInfo: "08:00–23:00", website: "不是網址" })] }]);
    const { proposalId, remaining } = await requestPlaceCards(db, { model: fake.model, places: null, now: () => now }, owner, tripId);
    expect(remaining).toBe(0);
    expect(fake.requests[0].request).toContain(`- 貝倫塔，在里斯本，排在 2027-02-05 [${tower}]`);
    expect(fake.requests[0].request).not.toContain(fado);

    const [proposal] = await listProposals(db, owner, tripId);
    expect(proposal).toMatchObject({ id: proposalId, scope: "item" });
    expect(proposal.operations).toEqual([
      expect.objectContaining({ op: "upsert_trip_place", placeId: tower, card: expect.objectContaining({ ticketInfo: "成人 €8", infoFetchedAt: now.toISOString() }) }),
      expect.objectContaining({ op: "upsert_trip_place", placeId: tart }),
    ]);
    await acceptProposal(db, editor, proposalId, [0, 1]);
    const page = (await getTripPlaceCards(db, owner, tripId))!;
    const towerCard = page.places.find((p) => p.placeId === tower)!.card!;
    expect(towerCard).toMatchObject({
      isMustSee: true,
      ticketInfo: "成人 €8",
      source: "ai",
      infoFetchedAt: now.toISOString(),
      website: "https://www.torrebelem.gov.pt/",
    });
    // 不是網址的官網不寫入
    expect(page.places.find((p) => p.placeId === tart)!.card!.website).toBeNull();
    expect(page.places.find((p) => p.placeId === fado)!.card!.blurb).toBe("聽法朵");

    // 搜尋費用計入用量
    const usage = await tripAiUsage(db, tripId);
    expect(usage.byFeature).toEqual([expect.objectContaining({ feature: "cards", calls: 1 })]);
    expect(usage.total.costUsd).toBeCloseTo(costUsd(FAKE_USAGE), 6);
    expect(costUsd(FAKE_USAGE)).toBeCloseTo(0.008 + 0.06 + 0.03, 6);

    await expect(requestPlaceCards(db, { model: fake.model, places: null }, owner, tripId)).rejects.toThrow("都已經有景點卡");
  });

  it("漏寫的地點附上問題重試一次；只有擁有者能請 AI", async () => {
    const { tripId, tower, tart } = await trip();
    const fake = fakeModel([{ cards: [card(tower)] }, { cards: [card(tower), card(tart)] }]);
    await requestPlaceCards(db, { model: fake.model, places: null }, owner, tripId);
    expect(fake.requests[1].request).toContain(`還有 1 個地點沒有寫卡：${tart}`);
    await expect(requestPlaceCards(db, { model: fake.model, places: null }, editor, tripId)).rejects.toThrow(PermissionError);
    await expect(requestPlaceCards(db, { model: null, places: null }, owner, tripId)).rejects.toThrow(AiUnavailableError);
  });

  it("住宿建議：建議區域與候選飯店，飯店經地點服務對應；保留最新一筆，成員看得到", async () => {
    const { tripId, segmentId } = await trip();
    const advice: LodgingOutput = {
      summary: "住老城區或自由大道附近，搭地鐵方便",
      areas: [
        { name: "希亞多", why: "購物與餐廳多，晚上熱鬧但安全", caveat: "坡道多" },
        { name: "自由大道", why: "地鐵直達機場", caveat: "" },
      ],
      hotels: [
        { name: "希亞多精品旅館（Chiado Boutique）", area: "希亞多", why: "步行可到主要景點", priceBand: "upscale", distanceNote: "到羅西歐廣場步行 8 分鐘" },
        { name: "自由大道商務旅館（Avenida Hotel）", area: "自由大道", why: "交通方便、房間大", priceBand: "mid", distanceNote: "地鐵站旁" },
      ],
    };
    const fake = fakeModel([], [advice, { ...advice, summary: "第二次的建議" }]);
    await requestLodgingAdvice(db, { model: fake.model, places: null }, owner, tripId, segmentId, "有電梯");
    expect(fake.requests[0].request).toContain("請建議「里斯本」這一段的住宿：2027-02-04 入住，住 3 晚。");
    expect(fake.requests[0].request).toContain("使用者的偏好：有電梯");
    await requestLodgingAdvice(db, { model: fake.model, places: null }, owner, tripId, segmentId);

    const view = (await getLodgingAdvice(db, editor, tripId)).get(segmentId)!;
    expect(view.summary).toBe("第二次的建議");
    expect(view.hotels.map((h) => [h.name, h.priceBand, h.verified])).toEqual([
      ["希亞多精品旅館（Chiado Boutique）", "upscale", false],
      ["自由大道商務旅館（Avenida Hotel）", "mid", false],
    ]);
    const hotelPlaces = await db.select().from(places);
    expect(hotelPlaces.filter((p) => p.kind === "hotel")).toHaveLength(2);
    await expect(requestLodgingAdvice(db, { model: fake.model, places: null }, editor, tripId, segmentId)).rejects.toThrow(PermissionError);
  });
});
