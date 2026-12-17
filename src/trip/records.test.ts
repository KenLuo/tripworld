import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, assertCanChangeRecord, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { itemRecords, items, places, tripMembers, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import {
  addItem,
  addRecord,
  addUnplannedItem,
  createTrip,
  deleteTrip,
  getTripView,
  removeItem,
  removeRecord,
  removeUnplannedItem,
  TripRuleError,
  undoLast,
  updateItem,
  updateRecord,
} from "./core";
import { getTripRecords } from "./read";
import { itemStatus } from "./record-status";

// 旅途記錄（里程碑三 T25）：多人各自記錄不互相覆蓋；記錄不在還原快照內，
// 還原規劃不影響記錄；會刪掉有記錄的項目的操作一律擋下。

describe.skipIf(!testDatabaseUrl)("旅途記錄", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let cityId: string;
  let castleId: string;
  let gardenId: string;

  const owner: Actor = { kind: "user", userId: "r-owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "r-editor", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "r-stranger", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "r-owner", name: "爸爸", email: "r-owner@example.com" },
      { id: "r-editor", name: "媽媽", email: "r-editor@example.com" },
      { id: "r-stranger", name: "路人", email: "r-stranger@example.com" },
    ]);
    [{ id: cityId }] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
    [{ id: castleId }] = await db.insert(places).values({ kind: "sight", name: "聖喬治城堡" }).returning();
    [{ id: gardenId }] = await db.insert(places).values({ kind: "sight", name: "貝倫塔" }).returning();
  });
  afterAll(async () => cleanup());

  /** 建立一趟有一位同行編輯者的行程，第一天放一個擇一項目與一個提醒。 */
  async function setup() {
    const tripId = await createTrip(db, "r-owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: cityId, nights: 3 }],
    });
    await db.insert(tripMembers).values({ tripId, userId: "r-editor", role: "editor" });
    const view = await getTripView(db, tripId);
    const variantId = view.segments[0].days[0].variants[0].id;
    const itemId = await addItem(db, tripId, "r-owner", {
      variantId,
      kind: "sight",
      title: "城堡或貝倫塔",
      choicePlaceIds: [castleId, gardenId],
      source: "user",
    });
    const noteId = await addItem(db, tripId, "r-owner", { variantId, kind: "note", title: "查潮汐", source: "user" });
    return { tripId, variantId, itemId, noteId };
  }

  const recordsOf = async (itemId: string) =>
    db.select().from(itemRecords).where(eq(itemRecords.itemId, itemId)).orderBy(itemRecords.recordedAt);

  it("兩個人在同一個項目各自記錄，不互相覆蓋；狀態以最後一筆有狀態的為準", async () => {
    const { tripId, itemId } = await setup();
    await addRecord(db, tripId, "r-owner", itemId, {
      status: "as_planned",
      chosenPlaceId: castleId,
      recordedAt: new Date("2026-02-04T10:00:00Z"),
    });
    await addRecord(db, tripId, "r-editor", itemId, {
      status: "changed",
      note: "下雨，只看了外圍",
      recordedAt: new Date("2026-02-04T11:00:00Z"),
    });
    await addRecord(db, tripId, "r-owner", itemId, {
      note: "城堡的夕陽很美",
      recordedAt: new Date("2026-02-04T12:00:00Z"),
    });

    const records = (await getTripRecords(db, owner, tripId))!;
    expect(records.map((r) => [r.recorderName, r.status, r.note])).toEqual([
      ["爸爸", "as_planned", null],
      ["媽媽", "changed", "下雨，只看了外圍"],
      ["爸爸", null, "城堡的夕陽很美"],
    ]);
    expect(itemStatus(records)).toBe("changed");
  });

  it("擇一只能選候選地點；提醒不打卡；空白記錄與未來時間被拒絕", async () => {
    const { tripId, itemId, noteId } = await setup();
    await expect(addRecord(db, tripId, "r-owner", itemId, { chosenPlaceId: cityId })).rejects.toThrow(
      "實際去的地點必須是這個項目的候選地點之一",
    );
    await expect(addRecord(db, tripId, "r-owner", noteId, { status: "as_planned" })).rejects.toThrow(
      "提醒不需要打卡",
    );
    await expect(addRecord(db, tripId, "r-owner", itemId, { note: "   " })).rejects.toThrow(TripRuleError);
    await expect(
      addRecord(db, tripId, "r-owner", itemId, {
        status: "as_planned",
        recordedAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }),
    ).rejects.toThrow("記錄時間不能晚於現在");
    expect(await recordsOf(itemId)).toHaveLength(0);
  });

  it("帶同一個識別碼重送不會重複；識別碼被別人用掉時拒絕", async () => {
    const { tripId, itemId } = await setup();
    const id = randomUUID();
    expect(await addRecord(db, tripId, "r-editor", itemId, { id, status: "skipped" })).toBe(id);
    expect(await addRecord(db, tripId, "r-editor", itemId, { id, status: "skipped" })).toBe(id);
    expect(await recordsOf(itemId)).toHaveLength(1);
    await expect(addRecord(db, tripId, "r-owner", itemId, { id, status: "skipped" })).rejects.toThrow(
      "記錄識別碼重複",
    );
  });

  it("還原規劃不影響記錄", async () => {
    const { tripId, itemId } = await setup();
    await updateItem(db, tripId, "r-owner", itemId, { title: "改名" });
    await addRecord(db, tripId, "r-editor", itemId, { status: "as_planned", note: "照計畫" });

    await undoLast(db, tripId);
    const [item] = await db.select().from(items).where(eq(items.id, itemId));
    expect(item.title).toBe("城堡或貝倫塔");
    expect((await recordsOf(itemId)).map((r) => r.note)).toEqual(["照計畫"]);
  });

  it("有記錄的項目不能刪除，也不能被還原刪掉", async () => {
    const { tripId, itemId } = await setup();
    await addRecord(db, tripId, "r-owner", itemId, { status: "skipped" });
    await expect(removeItem(db, tripId, "r-owner", itemId)).rejects.toThrow(
      "這個項目已有旅途記錄，不能刪除；可以在記錄中標記為跳過",
    );

    // 還原「新增城堡項目」那一步會刪掉它：擋下，項目與記錄都還在。
    await undoLast(db, tripId); // 先還原較晚的「新增提醒」，沒有記錄，可以還原
    await expect(undoLast(db, tripId)).rejects.toThrow("還原會刪掉已有旅途記錄的項目「城堡或貝倫塔」，無法還原");
    expect(await recordsOf(itemId)).toHaveLength(1);
  });

  it("補記計畫外項目：項目與第一筆記錄一起建立；重送不重複；之後不能被還原刪掉", async () => {
    const { tripId, variantId } = await setup();
    const recordId = randomUUID();
    const input = {
      variantId,
      kind: "meal" as const,
      title: "路邊的蛋塔店",
      record: { id: recordId, note: "排隊十分鐘，值得" },
    };
    const itemId = await addUnplannedItem(db, tripId, "r-editor", input);
    expect(await addUnplannedItem(db, tripId, "r-editor", input)).toBe(itemId);

    const view = await getTripView(db, tripId);
    const day = view.segments[0].days[0].variants[0].items.map((i) => i.title);
    expect(day).toEqual(["城堡或貝倫塔", "查潮汐", "路邊的蛋塔店"]);
    expect((await recordsOf(itemId)).map((r) => [r.status, r.note])).toEqual([["unplanned", "排隊十分鐘，值得"]]);

    await expect(undoLast(db, tripId)).rejects.toThrow("還原會刪掉已有旅途記錄的項目「路邊的蛋塔店」");
    await expect(updateRecord(db, tripId, recordId, { status: "as_planned" })).rejects.toThrow(
      "補記的計畫外項目不能改狀態",
    );
  });

  it("補記的項目：時段照補記時選的；可以連同記錄整個刪除；行程原本的項目不能這樣刪 #124", async () => {
    const { tripId, variantId, itemId } = await setup();
    const unplannedId = await addUnplannedItem(db, tripId, "r-editor", {
      variantId,
      kind: "meal",
      title: "補錯的居酒屋",
      time: { type: "slot", slot: "night" },
      record: { id: randomUUID(), note: "其實沒去" },
    });
    await addRecord(db, tripId, "r-editor", unplannedId, { note: "再補一句" });
    const [created] = await db.select().from(items).where(eq(items.id, unplannedId));
    expect(created.time).toEqual({ type: "slot", slot: "night" });

    expect(await removeUnplannedItem(db, tripId, "r-editor", unplannedId)).toEqual([]);
    expect(await db.select().from(items).where(eq(items.id, unplannedId))).toHaveLength(0);
    expect(await recordsOf(unplannedId)).toHaveLength(0);
    const view = await getTripView(db, tripId);
    expect(view.segments[0].days[0].variants[0].items.map((i) => [i.title, i.order])).toEqual([
      ["城堡或貝倫塔", 0],
      ["查潮汐", 1],
    ]);

    await addRecord(db, tripId, "r-owner", itemId, { status: "skipped" });
    await expect(removeUnplannedItem(db, tripId, "r-owner", itemId)).rejects.toThrow("只有補記的計畫外項目可以在這裡刪除");
    expect(await recordsOf(itemId)).toHaveLength(1);
  });

  it("修改記錄：未提供的不改、null 清除；清到全空時拒絕；刪除記錄後項目可以刪", async () => {
    const { tripId, itemId } = await setup();
    const id = await addRecord(db, tripId, "r-editor", itemId, { status: "changed", note: "原本的短文" });
    await updateRecord(db, tripId, id, { note: "改過的短文" });
    expect((await recordsOf(itemId))[0]).toMatchObject({ status: "changed", note: "改過的短文" });
    await updateRecord(db, tripId, id, { note: null });
    expect((await recordsOf(itemId))[0]).toMatchObject({ status: "changed", note: null });
    await expect(updateRecord(db, tripId, id, { status: null })).rejects.toThrow(TripRuleError);

    await removeRecord(db, tripId, id);
    await removeItem(db, tripId, "r-owner", itemId);
  });

  it("權限：成員才能記錄；本人才能修改；擁有者可以刪別人的；訪客看不到記錄", async () => {
    const { tripId, itemId } = await setup();
    const ownerRecord = await addRecord(db, tripId, "r-owner", itemId, { status: "as_planned" });
    const editorRecord = await addRecord(db, tripId, "r-editor", itemId, { note: "好玩" });

    await expect(assertCanChangeRecord(db, editor, tripId, editorRecord, "edit")).resolves.toBeUndefined();
    await expect(assertCanChangeRecord(db, owner, tripId, editorRecord, "edit")).rejects.toThrow(PermissionError);
    await expect(assertCanChangeRecord(db, owner, tripId, editorRecord, "delete")).resolves.toBeUndefined();
    await expect(assertCanChangeRecord(db, editor, tripId, ownerRecord, "delete")).rejects.toThrow(
      "只能刪除自己的記錄",
    );
    await expect(assertCanChangeRecord(db, stranger, tripId, editorRecord, "delete")).rejects.toThrow(
      PermissionError,
    );
    const guest: Actor = { kind: "guest", tripId, revealFields: [] };
    await expect(assertCanChangeRecord(db, guest, tripId, editorRecord, "edit")).rejects.toThrow(PermissionError);
    // 別的行程的記錄識別碼不能拿來用。
    const other = await setup();
    await expect(assertCanChangeRecord(db, owner, other.tripId, ownerRecord, "edit")).rejects.toThrow(
      PermissionError,
    );

    const forEditor = (await getTripRecords(db, editor, tripId))!;
    expect(forEditor.map((r) => [r.id, r.canEdit, r.canDelete])).toEqual([
      [ownerRecord, false, false],
      [editorRecord, true, true],
    ]);
    const forOwner = (await getTripRecords(db, owner, tripId))!;
    expect(forOwner.map((r) => [r.canEdit, r.canDelete])).toEqual([
      [true, true],
      [false, true],
    ]);
    expect(await getTripRecords(db, guest, tripId)).toEqual([]);
    expect(await getTripRecords(db, stranger, tripId)).toBeNull();
  });

  it("刪除行程時記錄一併刪除", async () => {
    const { tripId, itemId } = await setup();
    await addRecord(db, tripId, "r-owner", itemId, { status: "as_planned" });
    await deleteTrip(db, tripId);
    expect(await recordsOf(itemId)).toHaveLength(0);
  });
});
