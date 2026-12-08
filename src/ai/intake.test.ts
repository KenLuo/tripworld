import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, quotas, usageEvents, users } from "@/db/schema";
import type { LatLng, PlacesProvider } from "@/places/provider";
import { listProposals } from "@/proposals/engine";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, createTrip, getTripView } from "@/trip/core";

import { describeTripForAi } from "./context";
import { requestPlaceIntake } from "./intake";
import type { IntakeModel, IntakeOutput } from "./intake-model";
import type { AiRequest } from "./claude";

const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 0 };

// 以替身模型與替身地圖服務測試，不呼叫外部服務。

function fakeModel(answer: (request: AiRequest) => IntakeOutput) {
  const requests: AiRequest[] = [];
  const model: IntakeModel = {
    async fill(input) {
      requests.push(input);
      return { output: answer(input), usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

// 梅田店：連結上的座標附近只找得到這一家。
const UMEDA: LatLng = { lat: 34.7055, lng: 135.4983 };
const places_: PlacesProvider = {
  name: "google",
  async searchText(_query, options) {
    return options?.radius && options.bias && Math.abs(options.bias.lat - UMEDA.lat) < 0.01 ? ["g-umeda"] : ["g-suburb"];
  },
  async getLocation(id) {
    return id === "g-umeda" ? UMEDA : { lat: 34.6, lng: 135.6 };
  },
};

const LINK = "https://www.google.com/maps/place/Nankaibuhin+Umeda/@34.7055,135.4983,17z";

describe.skipIf(!testDatabaseUrl)("貼上地圖連結由 AI 填寫", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  let cityId: string;

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "stranger", name: "路人", email: "stranger@example.com" },
    ]);
    const [row] = await db.insert(places).values({ kind: "city", name: "大阪" }).returning();
    cityId = row.id;
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  const osaka = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "大阪",
      startDate: "2026-12-11",
      timezone: "Asia/Tokyo",
      segments: [{ cityPlaceId: cityId, nights: 3 }],
    });
    const view = await getTripView(db, tripId);
    const day2 = view.segments[0].days[1].variants[0].id;
    await addItem(db, tripId, "owner", { kind: "shopping", title: "梅田百貨", time: { type: "slot", slot: "morning" }, variantId: day2, source: "user" });
    return { tripId, day2 };
  };

  const answer = (patch: Partial<IntakeOutput> = {}): IntakeOutput => ({
    title: "南海部品 梅田店",
    kind: "shopping",
    description: "機車用品連鎖店。",
    variantId: null,
    slot: null,
    reason: "整理好了",
    ...patch,
  });

  it("加入未排入：地點用連結上那一家（座標交給 AI），AI 寫名稱與說明，提案直接採用", async () => {
    const { tripId } = await osaka();
    const fake = fakeModel(() => answer());
    const result = await requestPlaceIntake(db, { model: fake.model, places: places_ }, owner, tripId, LINK, { schedule: false });
    expect(result).toMatchObject({ title: "南海部品 梅田店", scheduled: false });
    expect(fake.requests[0].request).toContain("指定位置：34.70550,135.49830");
    expect(fake.requests[0].request).toContain("先放進未排入");

    const view = await getTripView(db, tripId);
    const added = view.unscheduled.find((i) => i.title === "南海部品 梅田店")!;
    expect(added).toMatchObject({ kind: "shopping", description: "機車用品連鎖店。", source: "ai" });
    const [place] = await db.select().from(places).where((await import("drizzle-orm")).eq(places.id, added.placeId!));
    expect(place.providerPlaceId).toBe("g-umeda");
    const [proposal] = await listProposals(db, owner, tripId);
    expect(proposal.status).toBe("accepted");
  });

  it("排入最佳時間：放進 AI 選的那一天與時段，回報那一天；之後給 AI 的背景附上位置", async () => {
    const { tripId, day2 } = await osaka();
    const fake = fakeModel(() => answer({ variantId: day2, slot: "afternoon", reason: "和梅田百貨同一區" }));
    const result = await requestPlaceIntake(db, { model: fake.model, places: places_ }, owner, tripId, LINK, { schedule: true });
    expect(result).toMatchObject({ scheduled: true, outcome: { firstDate: "2026-12-12" } });
    expect(fake.requests[0].request).toContain(`[${day2}]`);

    const view = await getTripView(db, tripId);
    const item = view.segments[0].days[1].variants[0].items.find((i) => i.title === "南海部品 梅田店")!;
    expect(item.time).toEqual({ type: "slot", slot: "afternoon" });
    const { text } = await describeTripForAi(db, tripId, { withIds: true });
    expect(text).toContain("南海部品 梅田店（Nankaibuhin Umeda）｛位置 34.7055,135.4983｝");
    expect(text).toContain("一律以這個座標為準");
  });

  it("AI 指定的日子不存在時退回未排入；沒有權限的人不能用", async () => {
    const { tripId } = await osaka();
    const fake = fakeModel(() => answer({ variantId: "00000000-0000-0000-0000-000000000000", slot: "morning" }));
    const result = await requestPlaceIntake(db, { model: fake.model, places: places_ }, owner, tripId, LINK, { schedule: true });
    expect(result.scheduled).toBe(false);
    expect((await getTripView(db, tripId)).unscheduled.map((i) => i.time)).toEqual([null]);
    await expect(requestPlaceIntake(db, { model: fake.model, places: places_ }, stranger, tripId, LINK, { schedule: false })).rejects.toThrow(PermissionError);
  });
});
