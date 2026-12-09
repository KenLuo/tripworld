import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { invites, places, tripMembers, users, wishItems } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";
import { createTrip } from "@/trip/core";

import { addInvite, InviteError, listInvites, removeInvite } from "./invites";
import {
  type Actor,
  assertAdmin,
  assertCanCreateTrip,
  assertCanOnTrip,
  assertCanOnWishItem,
  getTripAccess,
  listViewableTripIds,
  PermissionError,
  type TripAction,
  tripActions,
} from "./permissions";

describe.skipIf(!testDatabaseUrl)("權限", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  let otherTripId: string;

  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const editor: Actor = { kind: "user", userId: "editor", isAdmin: false };
  const stranger: Actor = { kind: "user", userId: "stranger", isAdmin: false };
  const admin: Actor = { kind: "user", userId: "admin", isAdmin: true };
  const anonymous: Actor = { kind: "anonymous" };
  const guest = (id: () => string): Actor => ({ kind: "guest", tripId: id(), revealFields: ["seat"] });

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    for (const id of ["owner", "editor", "stranger", "admin"]) {
      await db.insert(users).values({ id, name: id, email: `${id}@example.com`, isAdmin: id === "admin" });
    }
    const [city] = await db.insert(places).values({ kind: "city", name: "里斯本" }).returning();
    const input = { title: "葡萄牙", startDate: "2027-02-03", timezone: "Europe/Lisbon", segments: [{ cityPlaceId: city.id, nights: 3 }] };
    tripId = await createTrip(db, "owner", input);
    otherTripId = await createTrip(db, "stranger", input);
    await db.insert(tripMembers).values({ tripId, userId: "editor", role: "editor" });
  });

  afterAll(async () => {
    await cleanup();
  });

  // 每種角色對每個行程動作的預期結果。新增動作時這張表必須跟著補齊，否則型別檢查不過。
  const expected: Record<string, Record<TripAction, boolean>> = {
    擁有者: {
      "trip.view": true, "trip.edit": true, "trip.viewSensitive": true, "trip.useAi": true, "trip.record": true,
      "trip.manageMembers": true, "trip.manageShare": true, "trip.delete": true, "trip.export": true,
    },
    同行編輯者: {
      "trip.view": true, "trip.edit": true, "trip.viewSensitive": true, "trip.useAi": false, "trip.record": true,
      "trip.manageMembers": false, "trip.manageShare": false, "trip.delete": false, "trip.export": false,
    },
    訪客: {
      "trip.view": true, "trip.edit": false, "trip.viewSensitive": false, "trip.useAi": false, "trip.record": false,
      "trip.manageMembers": false, "trip.manageShare": false, "trip.delete": false, "trip.export": false,
    },
    非成員: {
      "trip.view": false, "trip.edit": false, "trip.viewSensitive": false, "trip.useAi": false, "trip.record": false,
      "trip.manageMembers": false, "trip.manageShare": false, "trip.delete": false, "trip.export": false,
    },
    "非成員的管理者": {
      "trip.view": false, "trip.edit": false, "trip.viewSensitive": false, "trip.useAi": false, "trip.record": false,
      "trip.manageMembers": false, "trip.manageShare": false, "trip.delete": false, "trip.export": false,
    },
    "其他行程的訪客": {
      "trip.view": false, "trip.edit": false, "trip.viewSensitive": false, "trip.useAi": false, "trip.record": false,
      "trip.manageMembers": false, "trip.manageShare": false, "trip.delete": false, "trip.export": false,
    },
    未登入: {
      "trip.view": false, "trip.edit": false, "trip.viewSensitive": false, "trip.useAi": false, "trip.record": false,
      "trip.manageMembers": false, "trip.manageShare": false, "trip.delete": false, "trip.export": false,
    },
  };
  const actors: Record<string, () => Actor> = {
    擁有者: () => owner,
    同行編輯者: () => editor,
    訪客: () => guest(() => tripId),
    非成員: () => stranger,
    "非成員的管理者": () => admin,
    "其他行程的訪客": () => guest(() => otherTripId),
    未登入: () => anonymous,
  };

  describe.each(Object.keys(expected))("%s對行程", (name) => {
    it.each(tripActions)("%s", async (action) => {
      const allowed = expected[name][action];
      const check = assertCanOnTrip(db, actors[name](), tripId, action);
      if (allowed) await expect(check).resolves.toBeUndefined();
      else await expect(check).rejects.toThrow(PermissionError);
    });
  });

  it("訪客只看得到擁有者開放的敏感欄位；成員全部看得到", async () => {
    const asGuest = await getTripAccess(db, guest(() => tripId), tripId);
    expect(asGuest.canSee("seat")).toBe(true);
    expect(asGuest.canSee("confirmationCode")).toBe(false);
    expect(asGuest.canSee("memberNames")).toBe(false);
    const asEditor = await getTripAccess(db, editor, tripId);
    expect(asEditor.canSee("confirmationCode")).toBe(true);
    const asStranger = await getTripAccess(db, stranger, tripId);
    expect(asStranger.canSee("seat")).toBe(false);
  });

  it("不存在的行程與沒有權限的訊息相同", async () => {
    const missing = "00000000-0000-0000-0000-000000000000";
    await expect(assertCanOnTrip(db, owner, missing, "trip.view")).rejects.toThrow("沒有權限檢視這趟行程");
    await expect(assertCanOnTrip(db, stranger, tripId, "trip.view")).rejects.toThrow("沒有權限檢視這趟行程");
  });

  it("行程列表只列出自己是成員的行程", async () => {
    expect(await listViewableTripIds(db, owner)).toEqual([tripId]);
    expect(await listViewableTripIds(db, editor)).toEqual([tripId]);
    expect(await listViewableTripIds(db, admin)).toEqual([]);
    expect(await listViewableTripIds(db, anonymous)).toEqual([]);
  });

  it("登入後才能建立行程", () => {
    expect(() => assertCanCreateTrip(editor)).not.toThrow();
    expect(() => assertCanCreateTrip(anonymous)).toThrow(PermissionError);
    expect(() => assertCanCreateTrip(guest(() => tripId))).toThrow(PermissionError);
  });

  it("願望清單只有本人可以使用", async () => {
    const [wish] = await db.insert(wishItems).values({ userId: "editor", rawInput: "辛特拉佩納宮" }).returning();
    await expect(assertCanOnWishItem(db, editor, wish.id)).resolves.toBeUndefined();
    await expect(assertCanOnWishItem(db, owner, wish.id)).rejects.toThrow(PermissionError);
    await expect(assertCanOnWishItem(db, admin, wish.id)).rejects.toThrow(PermissionError);
    await expect(assertCanOnWishItem(db, anonymous, wish.id)).rejects.toThrow(PermissionError);
  });

  it("只有管理者可以管理邀請名單；信箱以小寫保存", async () => {
    expect(() => assertAdmin(admin)).not.toThrow();
    await expect(addInvite(db, owner, "x@example.com")).rejects.toThrow(PermissionError);
    await expect(listInvites(db, editor)).rejects.toThrow(PermissionError);
    await expect(removeInvite(db, anonymous, "x@example.com")).rejects.toThrow(PermissionError);

    expect(await addInvite(db, admin, "  Mom@Example.com ")).toBe("mom@example.com");
    await addInvite(db, admin, "mom@example.com"); // 重複加入不出錯
    expect((await listInvites(db, admin)).map((i) => i.email)).toEqual(["mom@example.com"]);
    await expect(addInvite(db, admin, "not-an-email")).rejects.toThrow(InviteError);

    await removeInvite(db, admin, "MOM@example.com");
    expect(await db.select().from(invites)).toEqual([]);
  });
});
