import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { users, wishItems } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { createTrip, getTripView, moveItem } from "@/trip/core";
import { ensureCityPlace } from "@/places/cities";

import { addWish, addWishesToTrip, listWishes, normalizeTags, placeQueryFrom, removeWish, updateWish } from "./wishes";

const fake: PlacesProvider = {
  name: "google",
  searchText: async (query) => (query.includes("佩納宮") ? ["g-pena"] : []),
  getLocation: async () => ({ lat: 38.7876, lng: -9.3906 }),
};

describe("願望清單的文字處理", () => {
  it("一句話取出要查詢的地點；連結照用", () => {
    expect(placeQueryFrom("想去辛特拉佩納宮")).toBe("辛特拉佩納宮");
    expect(placeQueryFrom("https://maps.app.goo.gl/x")).toBe("https://maps.app.goo.gl/x");
    expect(normalizeTags([" #夜景", "夜景", "", "建築"])).toEqual(["夜景", "建築"]);
  });
});

describe.skipIf(!testDatabaseUrl)("願望清單", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const me: Actor = { kind: "user", userId: "me", isAdmin: false };
  const other: Actor = { kind: "user", userId: "other", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "me", name: "我", email: "me@example.com" },
      { id: "other", name: "別人", email: "other@example.com" },
    ]);
  });
  afterAll(async () => cleanup());

  it("加入條目時經地點服務整理；查不到的標示未驗證；清單只看得到自己的", async () => {
    const pena = await addWish(db, fake, me, { text: "想去辛特拉佩納宮", tags: ["城堡"] });
    const unknown = await addWish(db, fake, me, { text: "里斯本某家蛋塔", note: "朋友推薦" });
    expect(unknown.notice).toContain("找不到");
    await addWish(db, fake, other, { text: "別人的願望" });

    const list = await listWishes(db, me);
    expect(list.map((w) => w.rawInput)).toEqual(["里斯本某家蛋塔", "想去辛特拉佩納宮"]);
    expect(list.find((w) => w.id === pena.id)?.place).toMatchObject({ name: "辛特拉佩納宮", verification: "verified" });
    expect(list.find((w) => w.id === unknown.id)?.place?.verification).toBe("unverified");
  });

  it("只有本人可以修改與刪除；標籤會整理", async () => {
    const { id } = await addWish(db, null, me, { text: "波多書店" });
    await expect(updateWish(db, other, id, { tags: ["x"] })).rejects.toThrow(PermissionError);
    await expect(removeWish(db, other, id)).rejects.toThrow(PermissionError);
    await updateWish(db, me, id, { tags: ["#書店", "書店", "建築"], note: "排隊" });
    const [row] = await db.select().from(wishItems).where(eq(wishItems.id, id));
    expect(row).toMatchObject({ tags: ["書店", "建築"], note: "排隊" });
    await removeWish(db, me, id);
    expect(await db.select().from(wishItems).where(eq(wishItems.id, id))).toEqual([]);
  });

  it("條目放進行程的未排入；排進某一天後狀態變成已排入；不能用別人的條目", async () => {
    const ids: string[] = [];
    for (const text of ["佩納宮", "羅卡角", "雷加萊拉莊園"]) ids.push((await addWish(db, fake, me, { text })).id);
    const tripId = await createTrip(db, "me", {
      title: "辛特拉",
      startDate: "2027-02-09",
      timezone: "Europe/Lisbon",
      segments: [{ cityPlaceId: await ensureCityPlace(db, "辛特拉"), nights: 2 }],
    });
    expect(await addWishesToTrip(db, me, tripId, ids)).toBe(3);
    let view = await getTripView(db, tripId);
    // 佩納宮對到先前已驗證的同一地點，沿用那個地點的名稱。
    expect(view.unscheduled.map((i) => [i.title, i.wishItemId])).toEqual([
      ["辛特拉佩納宮", ids[0]],
      ["羅卡角", ids[1]],
      ["雷加萊拉莊園", ids[2]],
    ]);

    await moveItem(db, tripId, "me", view.unscheduled[0].id, view.segments[0].days[0].variants[0].id);
    view = await getTripView(db, tripId);
    const statuses = (await listWishes(db, me)).filter((w) => ids.includes(w.id)).map((w) => [w.rawInput, w.status]);
    expect(new Map(statuses as [string, string][])).toEqual(
      new Map([
        ["佩納宮", "scheduled"],
        ["羅卡角", "open"],
        ["雷加萊拉莊園", "open"],
      ]),
    );

    const theirs = await addWish(db, null, other, { text: "別人的" });
    await expect(addWishesToTrip(db, me, tripId, [theirs.id])).rejects.toThrow(PermissionError);
  });
});
