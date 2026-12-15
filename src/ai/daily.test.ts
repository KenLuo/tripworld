import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, quotas, usageEvents, users } from "@/db/schema";
import { acceptProposal, listProposals } from "@/proposals/engine";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, addRecord, addVariant, createTrip, getTripView } from "@/trip/core";

import { AiUnavailableError } from "./claude";
import { requestDailyProposal } from "./daily";
import type { DailyModel, DailyOutput } from "./daily-model";
import type { AiRequest } from "./claude";
import { tripAiUsage } from "./usage";

// 以替身模型測試，不呼叫 AI。
const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 3000, outputTokens: 4000, cacheWriteTokens: 0, cacheReadTokens: 0 };

function fakeModel(answers: DailyOutput[]) {
  const requests: AiRequest[] = [];
  const model: DailyModel = {
    async propose(input) {
      requests.push(input);
      const next = answers.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

type Item = DailyOutput["days"][number]["items"][number];
const item = (patch: Partial<Item> & Pick<Item, "title">): Item => ({
  existingItemId: null,
  kind: "sight",
  description: "",
  slot: null,
  place: null,
  isKey: false,
  arrival: null,
  ...patch,
});

describe.skipIf(!testDatabaseUrl)("AI 每日提案", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "stranger", name: "陌生人", email: "stranger@example.com" },
    ]);
    for (const name of ["里斯本", "波多"]) {
      const [row] = await db.insert(places).values({ kind: "city", name }).returning();
      city[name] = row.id;
    }
  });
  afterAll(async () => cleanup());
  beforeEach(async () => {
    await db.delete(usageEvents);
    await db.delete(quotas);
  });

  // 里斯本 2 晚（2/4、2/5 兩天）、波多 1 晚（2/6、2/7）；2/5 已排貝倫塔，未排入有百年蛋塔。
  const portugal = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 2 },
        { cityPlaceId: city["波多"], nights: 1 },
      ],
      travel: { originAirport: "TPE", arriveOffsetDays: 1, homeOffsetDays: 1 },
    });
    let view = await getTripView(db, tripId);
    const day2 = view.segments[0].days[1].variants[0].id;
    const tower = await addItem(db, tripId, "owner", { kind: "sight", title: "貝倫塔", time: { type: "slot", slot: "afternoon" }, variantId: day2, source: "user" });
    const tart = await addItem(db, tripId, "owner", { kind: "meal", title: "百年蛋塔", source: "user" });
    view = await getTripView(db, tripId);
    return { tripId, tower, tart, view, lisbon: view.segments[0] };
  };

  it("排整個城市段：保留已排的項目、排入未排入的項目、新增項目與當日標題；結果是 segment 提案", async () => {
    const { tripId, tower, tart, lisbon } = await portugal();
    const [d1, d2] = lisbon.days.map((d) => d.variants[0].id);
    const answer: DailyOutput = {
      summary: "第一天輕鬆逛老城，第二天走貝倫區",
      days: [
        {
          variantId: d1,
          title: "抵達里斯本，老城散步",
          summary: "隔天抵達，時差還在，只排附近散步。",
          items: [
            item({ title: "阿爾法瑪老城散步", place: "阿爾法瑪", slot: "afternoon", isKey: true }),
            item({ title: "老城小館晚餐", kind: "meal", slot: "dinner", arrival: { mode: "walk", note: "步行約 10 分鐘" } }),
          ],
        },
        {
          variantId: d2,
          title: "貝倫區的大航海時代",
          summary: "上午搭電車到貝倫區。",
          items: [
            item({ existingItemId: tower, title: "貝倫塔", slot: "morning" }),
            item({ existingItemId: tart, title: "百年蛋塔", kind: "meal", slot: "lunch" }),
            item({ title: "熱羅尼莫斯修道院", place: "熱羅尼莫斯修道院", slot: "afternoon", arrival: { mode: "walk", note: "步行約 5 分鐘" } }),
          ],
        },
      ],
    };
    const fake = fakeModel([answer]);
    const proposalId = await requestDailyProposal(db, { model: fake.model, places: null }, owner, tripId, { segmentId: lisbon.id }, "不要太早出門");

    const request = fake.requests[0].request;
    expect(request).toContain(`- 2027-02-04（里斯本第 1 天）[${d1}]`);
    expect(request).toContain(`- 2027-02-05（里斯本第 2 天）[${d2}]，已排 1 項`);
    expect(request).toContain("2/3 出發、2/4 抵達");
    expect(request).toContain(`百年蛋塔 [${tart}]`);
    expect(request).toContain("使用者的偏好：不要太早出門");
    expect(request).not.toContain("2027-02-06（");

    const [proposal] = await listProposals(db, owner, tripId);
    expect(proposal).toMatchObject({ id: proposalId, scope: "segment", prompt: "排里斯本的 2 天：不要太早出門" });
    expect(proposal.operations.map((op) => op.op)).toEqual([
      "update_variant",
      "add_item",
      "add_item",
      "update_variant",
      "update_item",
      "move_item",
      "update_item",
      "add_item",
    ]);
    // 不會刪除任何項目
    expect(proposal.operations.some((op) => op.op === "remove_item")).toBe(false);

    await acceptProposal(db, owner, proposalId, proposal.operations.map((_, i) => i));
    const after = await getTripView(db, tripId);
    const [day1, day2] = after.segments[0].days.map((d) => d.variants[0]);
    expect(day1.title).toBe("抵達里斯本，老城散步");
    expect(day1.items.map((i) => [i.title, i.time])).toEqual([
      ["阿爾法瑪老城散步", { type: "slot", slot: "afternoon" }],
      ["老城小館晚餐", { type: "slot", slot: "dinner" }],
    ]);
    expect(day1.items[0].isKey).toBe(true);
    expect(day1.items[0].placeId).toBeTruthy();
    expect(day1.items[1].arrival).toEqual({ legs: [{ mode: "walk" }], note: "步行約 10 分鐘" });
    expect(day2.items.map((i) => i.title)).toEqual(["貝倫塔", "百年蛋塔", "熱羅尼莫斯修道院"]);
    expect(day2.items[0].time).toEqual({ type: "slot", slot: "morning" });
    expect(after.unscheduled).toHaveLength(0);
    // 用量計入行程
    expect((await tripAiUsage(db, tripId)).byFeature).toEqual([expect.objectContaining({ feature: "daily", calls: 1 })]);
  });

  it("漏掉已排的項目或漏掉某一天時，附上問題重試一次", async () => {
    const { tripId, tower, lisbon } = await portugal();
    const [d1, d2] = lisbon.days.map((d) => d.variants[0].id);
    const fake = fakeModel([
      { summary: "x", days: [{ variantId: d2, title: "貝倫", summary: "", items: [item({ title: "熱羅尼莫斯修道院" })] }] },
      {
        summary: "補上了",
        days: [
          { variantId: d1, title: "抵達", summary: "", items: [] },
          { variantId: d2, title: "貝倫", summary: "", items: [item({ existingItemId: tower, title: "貝倫塔" }), item({ title: "熱羅尼莫斯修道院" })] },
        ],
      },
    ]);
    await requestDailyProposal(db, { model: fake.model, places: null }, owner, tripId, { segmentId: lisbon.id });
    expect(fake.requests[1].request).toContain("漏了 2027-02-04");
    expect(fake.requests[1].request).toContain("這幾天已排的項目要保留：貝倫塔");
    expect(await db.select().from(usageEvents)).toHaveLength(2);
  });

  it("只排一天：只能動那一天，範圍外的日子不收", async () => {
    const { tripId, lisbon, view } = await portugal();
    const d1 = lisbon.days[0].variants[0].id;
    const porto = view.segments[1].days[0].variants[0].id;
    const outside: DailyOutput = { summary: "x", days: [{ variantId: porto, title: "波多", summary: "", items: [item({ title: "萊羅書店" })] }] };
    await expect(
      requestDailyProposal(db, { model: fakeModel([outside, outside]).model, places: null }, owner, tripId, { dayId: lisbon.days[0].id }),
    ).rejects.toThrow(AiUnavailableError);

    const ok: DailyOutput = { summary: "抵達日輕鬆走", days: [{ variantId: d1, title: "抵達", summary: "", items: [item({ title: "河岸散步", slot: "evening" })] }] };
    const proposalId = await requestDailyProposal(db, { model: fakeModel([ok]).model, places: null }, owner, tripId, { dayId: lisbon.days[0].id });
    const proposal = (await listProposals(db, owner, tripId)).find((p) => p.id === proposalId)!;
    expect(proposal.scope).toBe("day");
    expect(proposal.prompt).toBe("排 2027-02-04 這一天");
  });

  it("排備案：只動那個備案，請求附上適用條件與主行程", async () => {
    const { tripId, lisbon } = await portugal();
    const day = lisbon.days[1];
    const backup = await addVariant(db, tripId, "owner", day.id, { label: "雨天備案", condition: "下雨時" });
    const answer: DailyOutput = {
      summary: "雨天改走室內",
      days: [{ variantId: backup, title: "雨天的貝倫", summary: "", items: [item({ title: "海事博物館", slot: "morning" })] }],
    };
    const fake = fakeModel([answer]);
    const proposalId = await requestDailyProposal(db, { model: fake.model, places: null }, owner, tripId, { variantId: backup });
    const request = fake.requests[0].request;
    expect(request).toContain(`備案「雨天備案」（適用：下雨時），識別碼用 [${backup}]`);
    expect(request).toContain("這一天的主行程是：貝倫塔");
    const proposal = (await listProposals(db, owner, tripId)).find((p) => p.id === proposalId)!;
    expect(proposal.prompt).toBe("排 2027-02-05 的備案「雨天備案」");
    await acceptProposal(db, owner, proposalId, proposal.operations.map((_, i) => i));
    const after = (await getTripView(db, tripId)).segments[0].days[1];
    expect(after.variants.find((v) => v.id === backup)!.items.map((i) => i.title)).toEqual(["海事博物館"]);
    expect(after.variants.find((v) => v.isPrimary)!.items.map((i) => i.title)).toEqual(["貝倫塔"]);
  });

  it("不是成員不能使用；沒設定 AI 時說明原因", async () => {
    const { tripId, lisbon } = await portugal();
    await expect(requestDailyProposal(db, { model: fakeModel([]).model, places: null }, stranger, tripId, { segmentId: lisbon.id })).rejects.toThrow(
      PermissionError,
    );
    await expect(requestDailyProposal(db, { model: null, places: null }, owner, tripId, { segmentId: lisbon.id })).rejects.toThrow(AiUnavailableError);
  });

  it("附上這位使用者以前在這個城市去過的地方（依旅途記錄），請 AI 預設不重複排、再訪時標示二訪", async () => {
    // 以前的一趟：里斯本去過熱羅尼莫斯修道院（打卡照計畫）
    const before = await createTrip(db, "owner", {
      title: "上次的里斯本",
      startDate: "2024-03-01",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: city["里斯本"], nights: 1 }],
    });
    const [{ id: monastery }] = await db.insert(places).values({ kind: "sight", name: "熱羅尼莫斯修道院" }).returning();
    const firstDay = (await getTripView(db, before)).segments[0].days[0].variants[0].id;
    const visited = await addItem(db, before, "owner", { kind: "sight", title: "修道院", placeId: monastery, variantId: firstDay, source: "user" });
    await addRecord(db, before, "owner", visited, { status: "as_planned", recordedAt: new Date("2024-03-01T10:00:00Z") });

    const { tripId, lisbon, view } = await portugal();
    const porto = view.segments[1];
    // 只檢查送給 AI 的請求；回答內容不重要（不符合規則時會重試一次再放棄）。
    const empty: DailyOutput = { summary: "", days: [] };
    const fake = fakeModel([empty, empty, empty, empty]);
    await requestDailyProposal(db, { model: fake.model, places: null }, owner, tripId, { segmentId: lisbon.id }).catch(() => null);
    expect(fake.requests[0].request).toContain("使用者以前在這些城市去過的地方");
    expect(fake.requests[0].request).toContain("- 里斯本：熱羅尼莫斯修道院（1 次，2024）");
    expect(fake.requests[0].instructions).toContain("二訪：");
    // 波多沒去過：不附
    await requestDailyProposal(db, { model: fake.model, places: null }, owner, tripId, { segmentId: porto.id }).catch(() => null);
    expect(fake.requests[2].request).not.toContain("以前在這些城市去過");
  });
});
