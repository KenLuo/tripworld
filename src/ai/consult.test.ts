import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, quotas, usageEvents, users } from "@/db/schema";
import { acceptProposal, listProposals } from "@/proposals/engine";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, createTrip, getTripView } from "@/trip/core";

import { requestItemConsult } from "./consult";
import type { ConsultModel, ConsultOutput, ConsultRequest } from "./consult-model";
import { AiUnavailableError } from "./skeleton-model";
import { tripAiUsage, usageByProposal } from "./usage";

const FAKE_USAGE = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 2000 };

// 以替身模型測試，不呼叫 AI。

function fakeModel(answers: ConsultOutput[]) {
  const requests: ConsultRequest[] = [];
  const model: ConsultModel = {
    async propose(input) {
      requests.push(input);
      const next = answers.shift();
      if (!next) throw new Error("替身沒有更多回答");
      return { output: next, usage: FAKE_USAGE };
    },
  };
  return { model, requests };
}

type Change = ConsultOutput["changes"][number];
const change = (patch: Partial<Change> & Pick<Change, "op">): Change => ({
  itemId: null,
  variantId: null,
  kind: null,
  title: null,
  description: null,
  slot: null,
  place: null,
  ...patch,
});

describe.skipIf(!testDatabaseUrl)("卡片的 AI 諮詢", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const viewer: Actor = { kind: "user", userId: "viewer", isAdmin: false };
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "viewer", name: "訪客", email: "viewer@example.com" },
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

  const portugal = async () => {
    const tripId = await createTrip(db, "owner", {
      title: "葡萄牙",
      startDate: "2027-02-03",
      timezone: "Europe/Lisbon",
      segments: [
        { cityPlaceId: city["里斯本"], nights: 5 },
        { cityPlaceId: city["波多"], nights: 4 },
      ],
    });
    let view = await getTripView(db, tripId);
    const day2 = view.segments[0].days[1].variants[0].id;
    const tower = await addItem(db, tripId, "owner", { kind: "sight", title: "貝倫塔", time: { type: "slot", slot: "morning" }, variantId: day2, source: "user" });
    await addItem(db, tripId, "owner", { kind: "meal", title: "百年蛋塔", time: { type: "slot", slot: "lunch" }, variantId: day2, source: "user" });
    const day5 = view.segments[0].days[4].variants[0].id;
    const fado = await addItem(db, tripId, "owner", { kind: "activity", title: "法朵表演", time: { type: "slot", slot: "night" }, variantId: day5, source: "user" });
    view = await getTripView(db, tripId);
    return { tripId, tower, fado, view };
  };

  it("天數不變：只調整這一項；把整趟行程與識別碼交給 AI，結果成為 item 提案", async () => {
    const { tripId, tower } = await portugal();
    const fake = fakeModel([
      {
        summary: "貝倫塔改成下午，避開早上的旅行團",
        changesNights: false,
        segments: null,
        changes: [change({ op: "update_item", itemId: tower, slot: "afternoon", description: "下午光線好、人較少" })],
      },
    ]);
    const proposalId = await requestItemConsult(db, { model: fake.model, places: null }, owner, tripId, tower, "早上人太多");
    expect(fake.requests[0].request).toContain(`使用者指定的項目：上午 貝倫塔 [${tower}]，在 2027-02-04（里斯本）`);
    expect(fake.requests[0].request).toContain("使用者想這樣改：早上人太多");
    expect(fake.requests[0].request).toContain("法朵表演");

    const [proposal] = await listProposals(db, owner, tripId);
    expect(proposal).toMatchObject({ id: proposalId, scope: "item", prompt: "「貝倫塔」：早上人太多" });
    expect(proposal.operations).toEqual([
      { op: "update_item", itemId: tower, changes: { description: "下午光線好、人較少", time: { type: "slot", slot: "afternoon" } } },
    ]);
    // 這次呼叫的用量連到提案，也計入行程的用量總表。
    expect((await usageByProposal(db, [proposalId])).get(proposalId)).toMatchObject({ calls: 1, inputTokens: 1000, outputTokens: 500 });
    expect((await tripAiUsage(db, tripId)).byFeature).toEqual([expect.objectContaining({ feature: "consult", calls: 1 })]);
    await acceptProposal(db, owner, proposalId, [0]);
    const view = await getTripView(db, tripId);
    expect(view.segments[0].days[1].variants[0].items.find((i) => i.id === tower)?.time).toEqual({ type: "slot", slot: "afternoon" });
  });

  it("天數改變：通盤調整城市段與項目；引用縮短後不存在的日子會附上問題重試", async () => {
    const { tripId, fado, view } = await portugal();
    const day1 = view.segments[0].days[0].variants[0].id;
    const day5 = view.segments[0].days[4].variants[0].id;
    const segments = [
      { segmentId: view.segments[0].id, city: "里斯本", localName: "Lisboa", englishName: "Lisbon", nights: 4, reason: "里斯本四晚就夠" },
      { segmentId: view.segments[1].id, city: "波多", localName: "Porto", englishName: "Porto", nights: 5, reason: "波多多一晚去杜羅河谷" },
    ];
    const fake = fakeModel([
      // 第一次：把法朵移到第 5 天（縮短後不存在）。
      { summary: "x", changesNights: true, segments, changes: [change({ op: "move_item", itemId: fado, variantId: day5 })] },
      {
        summary: "里斯本少一晚、波多多一晚，法朵改到第一晚",
        changesNights: true,
        segments,
        changes: [change({ op: "move_item", itemId: fado, variantId: day1 })],
      },
    ]);
    const proposalId = await requestItemConsult(db, { model: fake.model, places: null }, owner, tripId, fado, "想多留一天給波多");
    expect(fake.requests[1].request).toContain("那一天在調整晚數後就不存在了");
    expect(await db.select().from(usageEvents)).toHaveLength(2);

    const [proposal] = await listProposals(db, owner, tripId);
    expect(proposal.scope).toBe("segment");
    await acceptProposal(db, owner, proposalId, proposal.operations.map((_, i) => i));
    const after = await getTripView(db, tripId);
    expect(after.segments.map((s) => s.nights)).toEqual([4, 5]);
    expect(after.segments[0].days[0].variants[0].items.map((i) => i.title)).toEqual(["法朵表演"]);
    expect(after.segments[1].suggestionReason).toBe("波多多一晚去杜羅河谷");
  });

  it("新增項目可帶地點與時段；不能編造鐘點（只接受時段）", async () => {
    const { tripId, tower, view } = await portugal();
    const day2 = view.segments[0].days[1].variants[0].id;
    const fake = fakeModel([
      {
        summary: "貝倫塔旁加上發現者紀念碑",
        changesNights: false,
        segments: null,
        changes: [change({ op: "add_item", variantId: day2, kind: "sight", title: "發現者紀念碑", slot: "morning", place: "發現者紀念碑" })],
      },
    ]);
    await requestItemConsult(db, { model: fake.model, places: null }, owner, tripId, tower, "附近還有什麼");
    const [proposal] = await listProposals(db, owner, tripId);
    const op = proposal.operations[0];
    expect(op.op).toBe("add_item");
    if (op.op === "add_item") {
      expect(op.item).toMatchObject({ kind: "sight", title: "發現者紀念碑", time: { type: "slot", slot: "morning" } });
      expect(op.item.placeId).toBeTruthy();
    }
  });

  it("不是成員不能使用；沒設定 AI 或兩次都不合格時說明原因", async () => {
    const { tripId, tower } = await portugal();
    await expect(requestItemConsult(db, { model: fakeModel([]).model, places: null }, viewer, tripId, tower, "改")).rejects.toThrow(
      PermissionError,
    );
    await expect(requestItemConsult(db, { model: null, places: null }, owner, tripId, tower, "改")).rejects.toThrow(AiUnavailableError);
    const empty = { summary: "x", changesNights: false, segments: null, changes: [] };
    await expect(
      requestItemConsult(db, { model: fakeModel([empty, empty]).model, places: null }, owner, tripId, tower, "改"),
    ).rejects.toThrow("沒有任何變更");
  });
});
