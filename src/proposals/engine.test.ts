import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { changeLogs, places, proposals, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { addItem, createTrip, getTripView, setSegmentNights, type TripView, upsertTripPlace } from "@/trip/core";

import { describeOperation } from "./describe";
import {
  acceptProposal,
  autoAcceptIfFirstTime,
  createProposal,
  firstTimeState,
  isFirstTimeProposal,
  listProposals,
  ProposalError,
  rejectProposal,
  undoAcceptedProposal,
} from "./engine";

// 全部以固定的假提案測試，不依賴 AI。

describe.skipIf(!testDatabaseUrl)("提案引擎", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "editor", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  const city: Record<string, string> = {};

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    for (const id of ["owner", "editor", "stranger"]) {
      await db.insert(users).values({ id, name: id, email: `${id}@example.com` });
    }
    for (const name of ["里斯本", "辛特拉", "波多"]) {
      const [row] = await db.insert(places).values({ kind: "city", name }).returning();
      city[name] = row.id;
    }
  });
  afterAll(async () => cleanup());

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
    await db.insert(tripMembers).values({ tripId, userId: "editor", role: "editor" });
    return { tripId, view: await getTripView(db, tripId) };
  };
  const primary = (view: TripView, s: number, d: number) => view.segments[s].days[d].variants.find((v) => v.isPrimary)!;
  const propose = (tripId: string, operations: unknown, scope: "trip" | "day" = "day") =>
    createProposal(db, owner, tripId, { scope, prompt: "測試", summary: "固定的假提案", operations });

  it("格式不符的提案被拒絕，且不會存下來", async () => {
    const { tripId, view } = await portugal();
    const segmentId = view.segments[0].id;
    const bad = [
      [],
      [{ op: "teleport", segmentId }],
      [{ op: "update_segment", segmentId, changes: { nights: 0 } }],
      [{ op: "update_segment", segmentId, changes: {} }],
      [{ op: "remove_segment", segmentId, extra: true }],
      [{ op: "add_item", variantId: primary(view, 0, 0).id, item: { kind: "sight", title: "  " } }],
      [{ op: "add_item", variantId: primary(view, 0, 0).id, item: { kind: "sight", title: "x", time: { type: "clock", start: "25:00" } } }],
      "不是陣列",
    ];
    for (const operations of bad) {
      await expect(propose(tripId, operations)).rejects.toThrow(ProposalError);
    }
    expect(await db.select().from(proposals).where(eq(proposals.tripId, tripId))).toEqual([]);
  });

  it("引用別趟行程的內容、或骨架階段含每日項目，都會被拒絕", async () => {
    const a = await portugal();
    const b = await portugal();
    await expect(propose(a.tripId, [{ op: "remove_segment", segmentId: b.view.segments[0].id }])).rejects.toThrow("不存在");
    await expect(
      propose(a.tripId, [{ op: "add_item", variantId: primary(a.view, 0, 0).id, item: { kind: "sight", title: "貝倫塔" } }], "trip"),
    ).rejects.toThrow("骨架階段");
  });

  it("只有擁有者能請 AI 提案；非成員不能採用", async () => {
    const { tripId, view } = await portugal();
    const ops = [{ op: "update_segment", segmentId: view.segments[0].id, changes: { nights: 6 } }];
    await expect(createProposal(db, editor, tripId, { scope: "trip", prompt: "", summary: "x", operations: ops })).rejects.toThrow(
      PermissionError,
    );
    const id = await propose(tripId, ops, "trip");
    await expect(acceptProposal(db, stranger, id, [0])).rejects.toThrow(PermissionError);
    await expect(listProposals(db, stranger, tripId)).rejects.toThrow(PermissionError);
  });

  it("可只採用其中幾項；修改紀錄記下提案；整批還原回到採用前", async () => {
    const { tripId, view } = await portugal();
    const lisbonDay1 = primary(view, 0, 1).id;
    const id = await propose(tripId, [
      { op: "add_item", variantId: lisbonDay1, item: { kind: "sight", title: "貝倫塔", time: { type: "slot", slot: "morning" } } },
      { op: "add_item", variantId: lisbonDay1, item: { kind: "meal", title: "百年蛋塔", time: { type: "slot", slot: "lunch" } } },
      { op: "update_segment", segmentId: view.segments[1].id, changes: { nights: 3, suggestionReason: "波多三晚就夠" } },
      { op: "add_variant", dayId: view.segments[0].days[2].id, variant: { label: "雨天備案", condition: "下雨時" } },
    ]);

    // 採用第 1、3 項（不要百年蛋塔、不要備案）
    await acceptProposal(db, editor, id, [0, 2]);
    const after = await getTripView(db, tripId);
    expect(primary(after, 0, 1).items.map((i) => [i.title, i.source])).toEqual([["貝倫塔", "ai"]]);
    expect(after.segments[1]).toMatchObject({ nights: 3, suggestionReason: "波多三晚就夠" });
    expect(after.segments[0].days[2].variants).toHaveLength(1);

    const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
    expect(row).toMatchObject({ status: "partially_accepted", acceptedOperations: [0, 2], decidedBy: "editor" });
    const logs = await db.select().from(changeLogs).where(eq(changeLogs.proposalId, id));
    expect(logs.length).toBe(3); // 新增項目、改晚數、改建議理由
    await expect(acceptProposal(db, owner, id, [1])).rejects.toThrow("已經決定過");

    await undoAcceptedProposal(db, owner, id);
    const undone = await getTripView(db, tripId);
    expect(primary(undone, 0, 1).items).toEqual([]);
    expect(undone.segments[1]).toMatchObject({ nights: 4, suggestionReason: null });
    expect(undone.trip.totalNights).toBe(9);
    await expect(undoAcceptedProposal(db, owner, id)).rejects.toThrow("已經還原過");
  });

  it("增加晚數多出的一天不算變動；新增的備案算", async () => {
    const { tripId, view } = await portugal();
    const id = await propose(tripId, [
      { op: "update_segment", segmentId: view.segments[0].id, changes: { nights: 6 } },
      { op: "add_variant", dayId: view.segments[0].days[2].id, variant: { label: "雨天備案" } },
    ]);
    const outcome = await acceptProposal(db, owner, id, [0, 1]);
    expect(outcome.changedDayIds).toEqual([view.segments[0].days[2].id]);
    expect(outcome.firstDate).toBe(view.segments[0].days[2].date);
    expect(outcome.changedItemIds).toEqual([]);
  });

  it("任何一項無法套用時全部不套用，提案維持待決定", async () => {
    const { tripId, view } = await portugal();
    const id = await propose(tripId, [
      { op: "update_segment", segmentId: view.segments[0].id, changes: { nights: 7 } },
      { op: "remove_segment", segmentId: view.segments[0].id },
      { op: "remove_segment", segmentId: view.segments[1].id },
    ], "trip");
    await expect(acceptProposal(db, owner, id, [0, 1, 2])).rejects.toThrow("第 3 項無法套用");
    const same = await getTripView(db, tripId);
    expect(same.segments.map((s) => s.nights)).toEqual([5, 4]);
    expect((await db.select().from(proposals).where(eq(proposals.id, id)))[0].status).toBe("pending");
  });

  it("採用後若有其他修改，不能整批還原；拒絕的提案不能再採用", async () => {
    const { tripId, view } = await portugal();
    const id = await propose(tripId, [{ op: "update_segment", segmentId: view.segments[0].id, changes: { nights: 6 } }], "trip");
    await acceptProposal(db, owner, id, [0]);
    await setSegmentNights(db, tripId, "owner", view.segments[1].id, 5);
    await expect(undoAcceptedProposal(db, owner, id)).rejects.toThrow("已有其他修改");

    const other = await propose(tripId, [{ op: "move_segment", segmentId: view.segments[1].id, toOrder: 0 }], "trip");
    await rejectProposal(db, owner, other);
    await expect(acceptProposal(db, owner, other, [0])).rejects.toThrow("已經決定過");
    const list = await listProposals(db, editor, tripId);
    expect(list.map((p) => p.status)).toEqual(["rejected", "accepted"]);
  });

  it("只在空白日子加內容、排入未排入項目、寫新景點卡的提案視為第一次", async () => {
    const { tripId, view } = await portugal();
    const empty = primary(view, 0, 1).id;
    const filled = primary(view, 0, 2).id;
    await addItem(db, tripId, "owner", { kind: "sight", title: "已排的", source: "user", variantId: filled });
    const loose = await addItem(db, tripId, "owner", { kind: "sight", title: "未排入", source: "user" });
    const [spot] = await db.insert(places).values({ kind: "sight", name: "貝倫塔" }).returning();
    const [carded] = await db.insert(places).values({ kind: "sight", name: "有卡的" }).returning();
    await upsertTripPlace(db, tripId, { placeId: carded.id, blurb: "已經有卡", source: "user" });
    const now = await getTripView(db, tripId);
    const state = firstTimeState(now, [carded.id]);
    const add = (variantId: string) => ({ op: "add_item" as const, variantId, item: { kind: "sight" as const, title: "新的" } });

    expect(isFirstTimeProposal([add(empty), { op: "update_variant", variantId: empty, changes: { title: "第一天" } }], state)).toBe(true);
    expect(
      isFirstTimeProposal(
        [
          { op: "move_item", itemId: loose, toVariantId: empty },
          { op: "update_item", itemId: loose, changes: { time: { type: "slot", slot: "morning" } } },
        ],
        state,
      ),
    ).toBe(true);
    expect(isFirstTimeProposal([{ op: "upsert_trip_place", placeId: spot.id, card: { blurb: "新卡" } }], state)).toBe(true);
    // 已經有內容的日子、已經有卡的地點、修改既有內容，都要使用者自己勾選
    expect(isFirstTimeProposal([add(filled)], state)).toBe(false);
    expect(isFirstTimeProposal([{ op: "upsert_trip_place", placeId: carded.id, card: { blurb: "改寫" } }], state)).toBe(false);
    expect(isFirstTimeProposal([{ op: "update_segment", segmentId: view.segments[0].id, changes: { nights: 6 } }], state)).toBe(false);
  });

  it("第一次的提案直接全部採用並回報第一個有變動的日子；不是第一次的維持待決定", async () => {
    const { tripId, view } = await portugal();
    const day2 = primary(view, 0, 1).id;
    const day3 = primary(view, 0, 2).id;
    const first = await propose(tripId, [
      { op: "add_item", variantId: day3, item: { kind: "sight", title: "貝倫塔" } },
      { op: "add_item", variantId: day2, item: { kind: "meal", title: "蛋塔" } },
    ]);
    const outcome = await autoAcceptIfFirstTime(db, owner, first);
    expect(outcome?.changedVariantIds.sort()).toEqual([day2, day3].sort());
    expect(outcome?.firstDate).toBe(view.segments[0].days[1].date);
    expect(outcome?.changedItemIds).toHaveLength(2);
    expect(outcome?.changedDayIds.sort()).toEqual([view.segments[0].days[1].id, view.segments[0].days[2].id].sort());
    expect((await db.select().from(proposals).where(eq(proposals.id, first)))[0].status).toBe("accepted");

    const second = await propose(tripId, [{ op: "add_item", variantId: day2, item: { kind: "sight", title: "再加一個" } }]);
    expect(await autoAcceptIfFirstTime(db, owner, second)).toBeNull();
    expect((await db.select().from(proposals).where(eq(proposals.id, second)))[0].status).toBe("pending");
  });

  it("差異說明寫得出來源與結果", async () => {
    const { tripId, view } = await portugal();
    const itemId = await addItem(db, tripId, "owner", { kind: "sight", title: "熱羅尼莫斯修道院", source: "user", variantId: primary(view, 0, 1).id });
    const ctx = {
      segments: { [view.segments[1].id]: { city: "波多", nights: 4 } },
      days: {},
      variants: { [primary(view, 0, 2).id]: { label: "主行程", dayLabel: "2/5（里斯本）" } },
      items: { [itemId]: { title: "熱羅尼莫斯修道院", where: "2/4（里斯本）" } },
      places: { [city["辛特拉"]]: { name: "辛特拉" } },
    };
    expect(describeOperation({ op: "update_segment", segmentId: view.segments[1].id, changes: { nights: 3 } }, ctx)).toMatchObject({
      action: "change",
      before: "4 晚",
      after: "3 晚",
    });
    expect(describeOperation({ op: "move_item", itemId, toVariantId: primary(view, 0, 2).id }, ctx).text).toBe(
      "把「熱羅尼莫斯修道院」移到 2/5（里斯本）",
    );
    expect(describeOperation({ op: "add_segment", cityPlaceId: city["辛特拉"], nights: 2, atOrder: 1 }, ctx).text).toBe(
      "新增城市「辛特拉」2 晚，排在第 2 站",
    );
  });
});
