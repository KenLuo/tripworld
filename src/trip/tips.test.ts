import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { ensureCityPlace } from "@/places/cities";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { addTipSection, createTrip, moveTipSection, removeTipSection, TripRuleError, updateTipSection } from "./core";
import { getTripTips } from "./read";

// 行程資訊（里程碑二 T21）：新增、修改、刪除、排序；只能動自己這趟行程的區塊。

describe.skipIf(!testDatabaseUrl)("行程資訊", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "t-owner", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "t-stranger", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "t-owner", name: "擁有者", email: "owner@example.com" },
      { id: "t-stranger", name: "路人", email: "stranger@example.com" },
    ]);
  });
  afterAll(async () => cleanup());

  const trip = async () =>
    createTrip(db, "t-owner", {
      title: "葡萄牙",
      startDate: "2027-02-04",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: await ensureCityPlace(db, "里斯本"), nights: 3 }],
    });
  const titles = async (tripId: string) => (await getTripTips(db, owner, tripId))!.sections.map((s) => s.title);

  it("新增排在最後；修改標題、引言與條目；上移下移；刪除後順序遞補", async () => {
    const tripId = await trip();
    const a = await addTipSection(db, tripId, { title: "交通建議" });
    const b = await addTipSection(db, tripId, { title: "小提醒" });
    const c = await addTipSection(db, tripId, { title: "電車卡" });
    expect(await titles(tripId)).toEqual(["交通建議", "小提醒", "電車卡"]);

    await updateTipSection(db, tripId, a, {
      title: "交通",
      localTitle: "Transportes",
      lead: "里斯本坡多，善用電車。",
      items: [{ label: "28 號電車", text: "早上人少" }, { text: "Viva Viagem 卡可儲值" }],
    });
    const [first] = (await getTripTips(db, owner, tripId))!.sections;
    expect(first).toMatchObject({ title: "交通", localTitle: "Transportes", lead: "里斯本坡多，善用電車。" });
    expect(first.items).toEqual([{ label: "28 號電車", text: "早上人少" }, { text: "Viva Viagem 卡可儲值" }]);

    await moveTipSection(db, tripId, c, -1);
    expect(await titles(tripId)).toEqual(["交通", "電車卡", "小提醒"]);
    await moveTipSection(db, tripId, a, -1); // 已在最前，不變
    expect(await titles(tripId)).toEqual(["交通", "電車卡", "小提醒"]);

    await removeTipSection(db, tripId, a);
    expect(await titles(tripId)).toEqual(["電車卡", "小提醒"]);
    await moveTipSection(db, tripId, b, -1);
    expect(await titles(tripId)).toEqual(["小提醒", "電車卡"]);
  });

  it("不能修改或刪除別趟行程的區塊；空白標題被拒絕；非成員看不到", async () => {
    const one = await trip();
    const other = await trip();
    const section = await addTipSection(db, one, { title: "小提醒" });
    await expect(updateTipSection(db, other, section, { title: "改掉" })).rejects.toThrow(TripRuleError);
    await expect(removeTipSection(db, other, section)).rejects.toThrow(TripRuleError);
    await expect(updateTipSection(db, one, section, { title: "  " })).rejects.toThrow(TripRuleError);
    expect(await titles(one)).toEqual(["小提醒"]);
    expect(await getTripTips(db, stranger, one)).toBeNull();
  });
});
