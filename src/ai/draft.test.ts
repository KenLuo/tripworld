import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { quotas, tripDraftVersions, usageEvents, users, wishItems } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { getTripView } from "@/trip/core";

import { checkDraft, createTripFromDraft, type DraftInput, editDraft, getDraft, reviseDraft, revertDraft, startDraft, toContent } from "./draft";
import type { DraftModel, DraftOutput, DraftRequest } from "./draft-model";
import { AiUnavailableError } from "./skeleton-model";

// 全部以替身模型測試，不呼叫 AI。

function fakeModel(answers: DraftOutput[]) {
  const requests: DraftRequest[] = [];
  const model: DraftModel = {
    async propose(input) {
      requests.push(input);
      const next = answers.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return next;
    },
  };
  return { model, requests };
}

const city = (name: string, nights: number, sights: string[]) => ({
  city: name,
  nights,
  reason: `${name}值得住 ${nights} 晚`,
  arrival: null as DraftOutput["cities"][number]["arrival"],
  sights: sights.map((s) => ({ name: s, why: `${s}很有名` })),
});

const draft = (startDate: string, cities: ReturnType<typeof city>[], nights = cities.reduce((a, c) => a + c.nights, 0)): DraftOutput => ({
  title: "葡萄牙慢旅",
  summary: "里斯本與波多",
  period: { startDate, nights, reason: "二月人少、氣候溫和" },
  cities,
});

const fixed: DraftInput = { destination: "葡萄牙", dates: { mode: "fixed", startDate: "2027-02-03", nights: 9 } };
const flexible: DraftInput = {
  destination: "葡萄牙",
  dates: { mode: "flexible", from: "2027-02-01", to: "2027-03-01", nightsMin: 8, nightsMax: 12 },
};

describe("草案的檢查", () => {
  it("固定日期：出發日與總晚數必須照用，晚數加總要相符", () => {
    expect(checkDraft(draft("2027-02-03", [city("里斯本", 5, []), city("波多", 4, [])]), fixed)).toEqual([]);
    expect(checkDraft(draft("2027-02-04", [city("里斯本", 5, []), city("波多", 3, [])], 9), fixed)).toEqual(
      expect.arrayContaining(["總晚數 9 與各城市加總 8 不符", "出發日必須是 2027-02-03", "總晚數必須是 9"]),
    );
  });

  it("可彈性的期間：出發與回程要落在期間內，晚數在範圍內", () => {
    expect(checkDraft(draft("2027-02-10", [city("里斯本", 5, []), city("波多", 5, [])]), flexible)).toEqual([]);
    expect(checkDraft(draft("2027-02-25", [city("里斯本", 5, []), city("波多", 5, [])]), flexible)).toEqual([
      "回程不可晚於 2027-03-01",
    ]);
    expect(checkDraft(draft("2027-01-20", [city("里斯本", 3, []), city("波多", 3, [])]), flexible)).toEqual(
      expect.arrayContaining(["出發日不可早於 2027-02-01", "總晚數必須在 8 到 12 晚之間"]),
    );
  });

  it("修改後：取消勾選的維持取消，使用者自己加的景點保留", () => {
    const before = toContent(draft("2027-02-03", [city("里斯本", 5, ["貝倫塔", "百年蛋塔"]), city("波多", 4, ["萊羅書店"])]));
    before.cities[0].sights[1].selected = false;
    before.cities[0].sights.push({ name: "法朵餐廳", why: "", selected: true, addedBy: "user" });
    const after = toContent(draft("2027-02-03", [city("里斯本", 4, ["貝倫塔", "百年蛋塔", "辛特拉"]), city("波多", 5, [])]), before);
    expect(after.cities[0].sights.map((s) => [s.name, s.selected, s.addedBy])).toEqual([
      ["貝倫塔", true, "ai"],
      ["百年蛋塔", false, "ai"],
      ["辛特拉", true, "ai"],
      ["法朵餐廳", true, "user"],
    ]);
  });
});

describe.skipIf(!testDatabaseUrl)("建立行程的 AI 草案", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const other: Actor = { kind: "user", userId: "other", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "other", name: "別人", email: "other@example.com" },
    ]);
    await db.insert(wishItems).values({ userId: "owner", rawInput: "想去佩納宮" });
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  it("擬草案時帶入條件與願望清單；不合格會附上問題重試一次，兩次都計入次數", async () => {
    const { model, requests } = fakeModel([
      draft("2027-02-03", [city("里斯本", 5, ["貝倫塔"]), city("波多", 3, ["萊羅書店"])], 8),
      draft("2027-02-03", [city("里斯本", 5, ["貝倫塔"]), city("波多", 4, ["萊羅書店"])]),
    ]);
    const id = await startDraft(db, { model, places: null }, owner, { ...fixed, useWishes: true, preferences: "不想太趕" });
    expect(requests[0].request).toContain("日期固定：2027-02-03 出發，共 9 晚");
    expect(requests[0].request).toContain("想去佩納宮");
    expect(requests[0].request).toContain("不想太趕");
    expect(requests[1].request).toContain("總晚數必須是 9");
    expect(await db.select().from(usageEvents)).toHaveLength(2);

    const view = await getDraft(db, owner, id);
    expect(view.content.cities.map((c) => c.city)).toEqual(["里斯本", "波多"]);
    expect(view.versions).toHaveLength(1);
    await expect(getDraft(db, other, id)).rejects.toThrow(PermissionError);
  });

  it("兩次都不合格就丟出錯誤，不存草案", async () => {
    const bad = draft("2027-02-03", [city("里斯本", 2, [])], 2);
    const { model } = fakeModel([bad, bad]);
    await expect(startDraft(db, { model, places: null }, owner, fixed)).rejects.toThrow(AiUnavailableError);
    await expect(startDraft(db, { model: null, places: null }, owner, fixed)).rejects.toThrow(AiUnavailableError);
  });

  it("用一句話修改會留下新版本，可以回到先前的版本；使用者也能自己勾選與調整", async () => {
    const { model, requests } = fakeModel([
      draft("2027-02-03", [city("里斯本", 5, ["貝倫塔", "百年蛋塔"]), city("波多", 4, ["萊羅書店"])]),
      draft("2027-02-03", [city("里斯本", 3, ["貝倫塔"]), city("辛特拉", 2, ["佩納宮"]), city("波多", 4, ["萊羅書店"])]),
    ]);
    const id = await startDraft(db, { model, places: null }, owner, fixed);
    const first = await getDraft(db, owner, id);
    first.content.cities[0].sights[1].selected = false;
    await editDraft(db, owner, id, first.content);

    await reviseDraft(db, { model, places: null }, owner, id, "加一站辛特拉");
    expect(requests[1].request).toContain("使用者想這樣修改：加一站辛特拉");
    expect(requests[1].request).toContain('"selected":false');
    const second = await getDraft(db, owner, id);
    expect(second.content.cities.map((c) => `${c.city}${c.nights}`)).toEqual(["里斯本3", "辛特拉2", "波多4"]);
    expect(second.versions.map((v) => [v.version, v.instruction])).toEqual([
      [1, null],
      [2, "加一站辛特拉"],
    ]);

    // 自己改晚數：總晚數依城市重算。
    second.content.cities[2].nights = 5;
    await editDraft(db, owner, id, second.content);
    expect((await getDraft(db, owner, id)).content.period.nights).toBe(10);

    await revertDraft(db, owner, id, 1);
    expect((await getDraft(db, owner, id)).content.cities.map((c) => c.city)).toEqual(["里斯本", "波多"]);
    await expect(editDraft(db, other, id, second.content)).rejects.toThrow(PermissionError);
  });

  it("用草案建立行程：城市成為城市段，勾選的景點放進未排入；之後草案不能再改", async () => {
    const withArrival = city("波多", 4, ["萊羅書店"]);
    withArrival.arrival = { mode: "train", note: "火車約 3 小時" };
    const { model } = fakeModel([draft("2027-02-03", [city("里斯本", 5, ["貝倫塔", "百年蛋塔"]), withArrival])]);
    const id = await startDraft(db, { model, places: null }, owner, fixed);
    const content = (await getDraft(db, owner, id)).content;
    content.cities[0].sights[1].selected = false;
    content.cities[1].sights.push({ name: "法朵之家", why: "聽法朵", selected: true, addedBy: "user" });
    await editDraft(db, owner, id, content);

    const tripId = await createTripFromDraft(db, { places: null }, owner, id);
    const view = await getTripView(db, tripId);
    expect(view.trip).toMatchObject({ title: "葡萄牙慢旅", startDate: "2027-02-03", totalNights: 9, timezone: "Europe/Lisbon" });
    expect(view.segments.map((s) => s.nights)).toEqual([5, 4]);
    expect(view.segments[0].suggestionReason).toBe("里斯本值得住 5 晚");
    expect(view.segments[1].arrival).toEqual({ legs: [{ mode: "train" }], note: "火車約 3 小時" });
    expect(view.unscheduled.map((i) => [i.title, i.source])).toEqual([
      ["貝倫塔", "ai"],
      ["萊羅書店", "ai"],
      ["法朵之家", "user"],
    ]);
    expect(view.unscheduled[0].description).toBe("里斯本・貝倫塔很有名");

    // 重複送出回傳同一趟行程；已建立的草案不能再修改。
    expect(await createTripFromDraft(db, { places: null }, owner, id)).toBe(tripId);
    await expect(editDraft(db, owner, id, content)).rejects.toThrow("已經建立行程");
    await expect(createTripFromDraft(db, { places: null }, other, id)).rejects.toThrow(PermissionError);
    expect(await db.select().from(tripDraftVersions).where(eq(tripDraftVersions.draftId, id))).toHaveLength(1);
  });
});
