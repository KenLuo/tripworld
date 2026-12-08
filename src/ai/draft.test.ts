import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, bookings, places, quotas, tripDrafts, tripDraftVersions, usageEvents, users, wishItems } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { getTripView } from "@/trip/core";

import {
  addDraftArrangements,
  checkDraft,
  confirmDraftArrangement,
  createDraftShell,
  createTripFromDraft,
  type DraftInput,
  draftDates,
  draftInputSchema,
  editDraft,
  generateDraft,
  getDraft,
  removeDraftArrangement,
  reviseDraft,
  revertDraft,
  startDraft,
  toContent,
  updateDraftArrangement,
} from "./draft";
import type { DraftModel, DraftOutput, DraftRequest } from "./draft-model";
import { AiUnavailableError } from "./skeleton-model";
import { tripAiUsage } from "./usage";

// 全部以替身模型測試，不呼叫 AI。替身每次回報固定的用量。
const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 2000 };
// 1000×$4 + 500×$20 + 2000×$0.2，每百萬 token → $0.0144
const FAKE_COST = 0.0144;

function fakeModel(answers: DraftOutput[]) {
  const requests: DraftRequest[] = [];
  const model: DraftModel = {
    async propose(input) {
      requests.push(input);
      const next = answers.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

const city = (name: string, nights: number, sights: string[], englishName = name) => ({
  city: name,
  localName: englishName,
  englishName,
  nights,
  reason: `${name}值得住 ${nights} 晚`,
  arrival: null as DraftOutput["cities"][number]["arrival"],
  sights: sights.map((s) => ({ name: s, why: `${s}很有名` })),
});

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** 台灣出發、隔天抵達、回程隔天回到家的草案。 */
const draft = (departDate: string, cities: ReturnType<typeof city>[], nights = cities.reduce((a, c) => a + c.nights, 0)): DraftOutput => {
  const arriveDate = addDays(departDate, 1);
  const returnDate = addDays(arriveDate, cities.reduce((a, c) => a + c.nights, 0));
  return {
    title: "葡萄牙慢旅",
    summary: "里斯本與波多",
    period: {
      departDate,
      arriveDate,
      returnDate,
      homeDate: addDays(returnDate, 1),
      nights,
      reason: "二月人少、氣候溫和",
      outboundNote: "經伊斯坦堡轉機，約 17 小時，隔天上午抵達",
      returnNote: "約 16 小時，隔天晚上回到桃園",
    },
    cities,
    arrangementPlans: [],
  };
};

const input = (value: unknown) => draftInputSchema.parse(value);
// 2/3 出發，2/14 回到家：2/4 抵達，在當地 9 晚，2/13 搭回程。
const fixed: DraftInput = input({ destination: "葡萄牙", dates: { mode: "fixed", departDate: "2027-02-03", homeDate: "2027-02-14" } });
const flexible: DraftInput = input({ destination: "葡萄牙", originAirport: "khh", dates: { mode: "flexible", from: "2027-02-01", to: "2027-03-01", daysMin: 10, daysMax: 14 } });

describe("草案的條件與檢查", () => {
  it("出發地預設桃園；早期「抵達日＋晚數」的條件會換成「離家日＋回到家日」", () => {
    expect(fixed.originAirport).toBe("TPE");
    expect(flexible.originAirport).toBe("KHH");
    expect(input({ destination: "x", dates: { mode: "fixed", startDate: "2027-02-03", nights: 9 } }).dates).toEqual({
      mode: "fixed",
      departDate: "2027-02-03",
      homeDate: "2027-02-12",
    });
    expect(input({ destination: "x", dates: { mode: "flexible", from: "2027-02-01", to: "2027-03-01", nightsMin: 7, nightsMax: 12 } }).dates).toMatchObject({
      daysMin: 8,
      daysMax: 13,
    });
  });

  it("固定日期：出發日與回到家日照用，跨日抵達後晚數要接得起來", () => {
    expect(checkDraft(draft("2027-02-03", [city("里斯本", 5, []), city("波多", 4, [])]), fixed)).toEqual([]);
    const bad = draft("2027-02-03", [city("里斯本", 5, []), city("波多", 3, [])], 9);
    expect(checkDraft(bad, fixed)).toEqual(
      expect.arrayContaining(["總晚數 9 與各城市加總 8 不符", "回到家日必須是 2027-02-14"]),
    );
    const gap = draft("2027-02-03", [city("里斯本", 5, []), city("波多", 4, [])]);
    gap.period.returnDate = "2027-02-12";
    expect(checkDraft(gap, fixed)).toContain("搭回程日減抵達日必須等於總晚數 9");
  });

  it("可彈性的期間：出發與回到家要落在期間內，從出發到回到家的天數在範圍內", () => {
    expect(checkDraft(draft("2027-02-10", [city("里斯本", 5, []), city("波多", 5, [])]), flexible)).toEqual([]);
    expect(checkDraft(draft("2027-02-20", [city("里斯本", 5, []), city("波多", 5, [])]), flexible)).toEqual(["回到家日不可晚於 2027-03-01"]);
    expect(checkDraft(draft("2027-01-25", [city("里斯本", 3, []), city("波多", 3, [])]), flexible)).toEqual(
      expect.arrayContaining(["出發日不可早於 2027-02-01", "從出發到回到家要在 10 到 14 天之間"]),
    );
  });

  it("存檔格式記下抵達與回程的相差天數；改出發日或晚數時往返日期一起移動", () => {
    const content = toContent(draft("2027-02-03", [city("里斯本", 5, [], "Lisbon"), city("波多", 4, [], "Porto")]));
    expect(content.period).toMatchObject({ startDate: "2027-02-04", nights: 9, arriveOffset: 1, homeOffset: 1 });
    expect(content.cities[0]).toMatchObject({ localName: "Lisbon", englishName: "Lisbon" });
    expect(draftDates(content.period)).toEqual({ departDate: "2027-02-03", arriveDate: "2027-02-04", returnDate: "2027-02-13", homeDate: "2027-02-14" });
    expect(draftDates({ ...content.period, nights: 10 }).homeDate).toBe("2027-02-15");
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

  it("擬草案時帶入出發地、條件與願望清單；不合格會附上問題重試一次，兩次都計入次數與費用", async () => {
    const { model, requests } = fakeModel([
      draft("2027-02-03", [city("里斯本", 5, ["貝倫塔"]), city("波多", 3, ["萊羅書店"])]),
      draft("2027-02-03", [city("里斯本", 5, ["貝倫塔"]), city("波多", 4, ["萊羅書店"])]),
    ]);
    const id = await startDraft(db, { model, places: null }, owner, { ...fixed, useWishes: true, preferences: "不想太趕" });
    expect(requests[0].request).toContain("出發地：台北（TPE）");
    expect(requests[0].request).toContain("日期固定：2027-02-03 從出發地出發，2027-02-14 回到出發地");
    expect(requests[0].request).toContain("想去佩納宮");
    expect(requests[0].request).toContain("不想太趕");
    expect(requests[1].request).toContain("回到家日必須是 2027-02-14");
    expect(await db.select().from(usageEvents)).toHaveLength(2);

    const view = await getDraft(db, owner, id);
    expect(view.content!.cities.map((c) => c.city)).toEqual(["里斯本", "波多"]);
    expect(view.versions).toHaveLength(1);
    expect(view.versions[0].usage).toMatchObject({ calls: 2, inputTokens: 2000, outputTokens: 1000, cacheReadTokens: 4000 });
    expect(view.usage.costUsd).toBeCloseTo(FAKE_COST * 2, 6);
    await expect(getDraft(db, other, id)).rejects.toThrow(PermissionError);
  });

  it("兩次都不合格就丟出錯誤，不存草案；已花的用量照記", async () => {
    const before = (await db.select().from(aiCalls)).length;
    const bad = draft("2027-02-03", [city("里斯本", 2, [])], 3);
    const { model } = fakeModel([bad, bad]);
    await expect(startDraft(db, { model, places: null }, owner, fixed)).rejects.toThrow(AiUnavailableError);
    expect((await db.select().from(aiCalls)).length).toBe(before + 2);
    await expect(startDraft(db, { model: null, places: null }, owner, fixed)).rejects.toThrow(AiUnavailableError);
  });

  it("用一句話修改會留下新版本並記下這次的用量，可以回到先前的版本；使用者也能自己勾選與調整", async () => {
    const { model, requests } = fakeModel([
      draft("2027-02-03", [city("里斯本", 5, ["貝倫塔", "百年蛋塔"]), city("波多", 4, ["萊羅書店"])]),
      draft("2027-02-03", [city("里斯本", 3, ["貝倫塔"]), city("辛特拉", 2, ["佩納宮"]), city("波多", 4, ["萊羅書店"])]),
    ]);
    const id = await startDraft(db, { model, places: null }, owner, fixed);
    const first = await getDraft(db, owner, id);
    first.content!.cities[0].sights[1].selected = false;
    await editDraft(db, owner, id, first.content!);

    await reviseDraft(db, { model, places: null }, owner, id, "加一站辛特拉");
    expect(requests[1].request).toContain("使用者想這樣修改：加一站辛特拉");
    expect(requests[1].request).toContain('"selected":false');
    expect(requests[1].request).toContain('"homeDate":"2027-02-14"');
    const second = await getDraft(db, owner, id);
    expect(second.content!.cities.map((c) => `${c.city}${c.nights}`)).toEqual(["里斯本3", "辛特拉2", "波多4"]);
    expect(second.versions.map((v) => [v.version, v.instruction, v.usage?.calls])).toEqual([
      [1, null, 1],
      [2, "加一站辛特拉", 1],
    ]);

    // 自己改晚數：總晚數依城市重算，回到家日跟著移動。
    second.content!.cities[2].nights = 5;
    await editDraft(db, owner, id, second.content!);
    const edited = (await getDraft(db, owner, id)).content!;
    expect(edited.period.nights).toBe(10);
    expect(draftDates(edited.period).homeDate).toBe("2027-02-15");

    await revertDraft(db, owner, id, 1);
    expect((await getDraft(db, owner, id)).content!.cities.map((c) => c.city)).toEqual(["里斯本", "波多"]);
    await expect(editDraft(db, other, id, second.content!)).rejects.toThrow(PermissionError);
  });

  it("用草案建立行程：往返資訊、城市的當地與英文名稱、勾選的景點放進未排入；草案的用量併入行程", async () => {
    const withArrival = city("波多", 4, ["萊羅書店"], "Porto");
    withArrival.arrival = { mode: "train", note: "火車約 3 小時" };
    const lisbon = { ...city("里斯本", 5, ["貝倫塔", "百年蛋塔"], "Lisbon"), localName: "Lisboa" };
    const { model } = fakeModel([draft("2027-02-03", [lisbon, withArrival])]);
    const id = await startDraft(db, { model, places: null }, owner, fixed);
    const content = (await getDraft(db, owner, id)).content!;
    content.cities[0].sights[1].selected = false;
    content.cities[1].sights.push({ name: "法朵之家", why: "聽法朵", selected: true, addedBy: "user" });
    await editDraft(db, owner, id, content);

    const tripId = await createTripFromDraft(db, { places: null }, owner, id);
    const view = await getTripView(db, tripId);
    expect(view.trip).toMatchObject({
      title: "葡萄牙慢旅",
      startDate: "2027-02-04",
      totalNights: 9,
      timezone: "Europe/Lisbon",
      originAirport: "TPE",
      arriveOffsetDays: 1,
      homeOffsetDays: 1,
      outboundNote: "經伊斯坦堡轉機，約 17 小時，隔天上午抵達",
    });
    expect(view.segments.map((s) => s.nights)).toEqual([5, 4]);
    const [lisbonPlace] = await db.select().from(places).where(eq(places.id, view.segments[0].cityPlaceId));
    expect(lisbonPlace).toMatchObject({ name: "里斯本", localName: "Lisboa", englishName: "Lisbon" });
    expect(view.segments[1].arrival).toEqual({ legs: [{ mode: "train" }], note: "火車約 3 小時" });
    expect(view.unscheduled.map((i) => [i.title, i.source])).toEqual([
      ["貝倫塔", "ai"],
      ["萊羅書店", "ai"],
      ["法朵之家", "user"],
    ]);

    const usage = await tripAiUsage(db, tripId);
    expect(usage.total.calls).toBe(1);
    expect(usage.byFeature.map((f) => f.feature)).toEqual(["draft"]);
    expect(usage.total.costUsd).toBeCloseTo(FAKE_COST, 6);

    // 重複送出回傳同一趟行程；已建立的草案不能再修改。
    expect(await createTripFromDraft(db, { places: null }, owner, id)).toBe(tripId);
    await expect(editDraft(db, owner, id, content)).rejects.toThrow("已經建立行程");
    await expect(createTripFromDraft(db, { places: null }, other, id)).rejects.toThrow(PermissionError);
    expect(await db.select().from(tripDraftVersions).where(eq(tripDraftVersions.draftId, id))).toHaveLength(1);
  });

  describe("已確定的安排與提問", () => {
    // 2/3 晚上起飛、2/4 早上抵達里斯本；2/13 回程。里斯本住 2/4–2/9（5 晚），波多 2/9–2/13。
    const outbound = { kind: "flight", title: "TK 25 台北 → 伊斯坦堡", startDate: "2027-02-03", startTime: "23:30", endDate: "2027-02-04", endTime: "06:10", from: "桃園 TPE", to: "伊斯坦堡 IST", confirmationCode: "ABC123" };
    const hotel = { kind: "lodging", title: "Hotel Avenida", city: "里斯本", startDate: "2027-02-04", startTime: "15:00", endDate: "2027-02-09" };
    const wrongHotel = { kind: "lodging", title: "Porto Inn", city: "波多", startDate: "2027-02-08", endDate: "2027-02-11" };

    it("準備中的草案：先填安排、回答提問，再請 AI 擬；只用核對過的安排，衝突會附上問題重試", async () => {
      const id = await createDraftShell(db, owner, fixed);
      expect((await getDraft(db, owner, id)).content).toBeNull();
      await addDraftArrangements(db, owner, id, [outbound, hotel], "user");
      const [pendingId] = await addDraftArrangements(db, owner, id, [wrongHotel], "parsed");
      await expect(addDraftArrangements(db, other, id, [hotel], "user")).rejects.toThrow(PermissionError);
      await expect(addDraftArrangements(db, owner, id, [{ ...hotel, endDate: undefined }], "user")).rejects.toThrow("住宿要填入住日與退房日");
      await db.update(tripDrafts).set({
        interview: [
          { question: "每天想走多少？", why: "", options: ["慢慢走", "多看一點"], answer: { chosen: ["慢慢走"], other: "長輩膝蓋不好", skipped: false } },
          { question: "要租車嗎？", why: "", options: ["要", "不要"], answer: { chosen: [], other: "", skipped: true } },
        ],
      }).where(eq(tripDrafts.id, id));

      // 第一次把住宿放在波多那幾晚（里斯本只排 4 晚），第二次修正。
      const plans = [{ index: 0, plan: "06:10 抵達後搭地鐵紅線約 40 分到市區" }, { index: 1, plan: "從機場搭計程車約 25 分" }];
      const { model, requests } = fakeModel([
        { ...draft("2027-02-03", [city("里斯本", 4, []), city("波多", 5, [])]), arrangementPlans: plans },
        { ...draft("2027-02-03", [city("里斯本", 5, ["貝倫塔"]), city("波多", 4, [])]), arrangementPlans: plans },
      ]);
      await generateDraft(db, { model, places: null }, owner, id);
      expect(requests[0].request).toContain("#0 機票：TK 25 台北 → 伊斯坦堡，桃園 TPE → 伊斯坦堡 IST，2/3 23:30 出發，2/4 06:10 抵達");
      expect(requests[0].request).toContain("#1 住宿：Hotel Avenida，里斯本，2/4 15:00 入住，2/9 退房，5 晚");
      expect(requests[0].request).not.toContain("Porto Inn");
      expect(requests[0].request).not.toContain("ABC123");
      expect(requests[0].request).toContain("答：慢慢走；長輩膝蓋不好");
      expect(requests[0].request).not.toContain("要租車嗎");
      expect(requests[0].instructions).toContain("已確定的安排");
      expect(requests[1].request).toContain("住宿「Hotel Avenida」2/4 入住、2/9 退房，沒有落在同一個城市段的日期內");
      await expect(generateDraft(db, { model, places: null }, owner, id)).rejects.toThrow("草案已經擬好了");

      const view = await getDraft(db, owner, id);
      expect(view.content!.arrangementPlans.map((p) => p.plan)).toEqual(plans.map((p) => p.plan));
      expect(view.conflicts).toEqual([]);

      // 核對解析出來的住宿後，它和草案的城市日期衝突，會列出來。
      await confirmDraftArrangement(db, owner, id, pendingId);
      expect((await getDraft(db, owner, id)).conflicts).toEqual(["住宿「Porto Inn」2/8 入住、2/11 退房，沒有落在同一個城市段的日期內"]);
      await updateDraftArrangement(db, owner, id, pendingId, { ...wrongHotel, startDate: "2027-02-09" });
      expect((await getDraft(db, owner, id)).conflicts).toEqual([]);
      await removeDraftArrangement(db, owner, id, pendingId);

      // 建立行程：安排成為訂位，在對應的日子產生項目（鐘點來自確定的時刻），附上 AI 的銜接方式。
      const tripId = await createTripFromDraft(db, { places: null }, owner, id);
      const tripView = await getTripView(db, tripId);
      const items = tripView.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items.map((i) => ({ ...i, date: d.date })))));
      expect(items.map((i) => [i.date, i.kind, i.title, i.time])).toEqual([
        ["2027-02-04", "flight", "TK 25 台北 → 伊斯坦堡（抵達）", { type: "clock", start: "06:10" }],
        ["2027-02-04", "lodging", "入住 Hotel Avenida", { type: "clock", start: "15:00" }],
        ["2027-02-09", "lodging", "退房 Hotel Avenida", undefined],
      ].map(([date, kind, title, time]) => [date, kind, title, time ?? null]));
      expect(items[0].description).toContain("搭地鐵紅線");
      const tripBookings = await db.select().from(bookings).where(eq(bookings.tripId, tripId));
      expect(tripBookings.map((b) => [b.kind, b.reviewed, b.confirmationCode])).toEqual(
        expect.arrayContaining([["flight", true, "ABC123"], ["lodging", true, null]]),
      );
      expect(tripBookings.find((b) => b.kind === "lodging")!.segmentId).toBe(tripView.segments[0].id);
      await expect(addDraftArrangements(db, owner, id, [hotel], "user")).rejects.toThrow("已經建立行程");
    });

    it("有航班時，日期以航班為準，不檢查原本的日期條件", () => {
      const output = { ...draft("2027-02-05", [city("里斯本", 5, [])]), arrangementPlans: [{ index: 0, plan: "x" }] };
      const flight = { kind: "flight" as const, title: "TK 1", startDate: "2027-02-05" };
      expect(checkDraft(output, fixed, [])).toContain("出發日必須是 2027-02-03");
      expect(checkDraft(output, fixed, [flight])).toEqual([]);
      expect(checkDraft({ ...output, arrangementPlans: [] }, fixed, [flight])).toEqual(["arrangementPlans 缺少已確定安排 #0 的銜接方式"]);
    });
  });
});
