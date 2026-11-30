"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  type Actor,
  assertAdmin,
  assertCanCreateTrip,
  assertCanOnTrip,
  PermissionError,
  type TripAction,
} from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { ensureCityPlace } from "@/places/cities";
import { guessTripTimezone } from "@/places/timezones";
import { loadMissingSeedsFor } from "@/seed/load";
import {
  addEditor,
  addSegment,
  createTrip,
  moveSegment,
  removeEditor,
  removeSegment,
  setSegmentNights,
  transferNights,
  TripRuleError,
} from "@/trip/core";

// 行程畫面的所有寫入動作。每個動作都重新讀取登入身分並經權限模組檢查，
// 不信任畫面傳來的任何身分或角色；寫入一律經由行程核心邏輯。

export type ActionResult = { error?: string; message?: string };

async function run(work: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const message = await work();
    refresh();
    return message ? { message } : {};
  } catch (error) {
    if (error instanceof TripRuleError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

async function authorize(tripId: string, action: TripAction): Promise<Actor & { kind: "user" }> {
  const actor = await getActor();
  await assertCanOnTrip(getDb(), actor, tripId, action);
  return actor as Actor & { kind: "user" };
}

export type NewTripInput = {
  title: string;
  startDate: string;
  /** 只在城市判斷不出時區時，由使用者補選。 */
  timezone?: string;
  segments: { city: string; nights: number }[];
};

export async function createTripAction(input: NewTripInput): Promise<ActionResult> {
  let tripId: string | undefined;
  const result = await run(async () => {
    const actor = await getActor();
    assertCanCreateTrip(actor);
    if (!input.title.trim()) throw new TripRuleError("請輸入行程名稱");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new TripRuleError("請選擇出發日期");
    // 時區依城市自動判斷；判斷不出來才用使用者補選的時區。
    const timezone = guessTripTimezone(input.segments.map((s) => s.city))?.timezone ?? input.timezone?.trim();
    if (!timezone) throw new TripRuleError("無法從城市判斷時區，請選擇目的地時區");
    if (!Intl.supportedValuesOf("timeZone").includes(timezone)) throw new TripRuleError("時區格式不正確");
    const db = getDb();
    const segments = [];
    for (const segment of input.segments) {
      segments.push({ cityPlaceId: await ensureCityPlace(db, segment.city), nights: Number(segment.nights) });
    }
    tripId = await createTrip(db, actor.userId, {
      title: input.title.trim(),
      startDate: input.startDate,
      timezone,
      segments,
    });
  });
  if (tripId) redirect(`/trips/${tripId}`);
  return result;
}

export async function setNightsAction(tripId: string, segmentId: string, nights: number) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await setSegmentNights(getDb(), tripId, actor.userId, segmentId, nights);
  });
}

export async function transferNightsAction(
  tripId: string,
  input: { fromSegmentId: string; toSegmentId: string; nights: number },
) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await transferNights(getDb(), tripId, actor.userId, input);
  });
}

export async function moveSegmentAction(tripId: string, segmentId: string, toOrder: number) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await moveSegment(getDb(), tripId, actor.userId, segmentId, toOrder);
  });
}

export async function addSegmentAction(tripId: string, input: { city: string; nights: number }) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    const db = getDb();
    const cityPlaceId = await ensureCityPlace(db, input.city);
    await addSegment(db, tripId, actor.userId, { cityPlaceId, nights: Number(input.nights) });
  });
}

export async function removeSegmentAction(tripId: string, segmentId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await removeSegment(getDb(), tripId, actor.userId, segmentId);
  });
}

export async function addEditorAction(tripId: string, email: string) {
  return run(async () => {
    await authorize(tripId, "trip.manageMembers");
    await addEditor(getDb(), tripId, email);
    return `已加入 ${email.trim().toLowerCase()}`;
  });
}

export async function removeEditorAction(tripId: string, userId: string) {
  return run(async () => {
    await authorize(tripId, "trip.manageMembers");
    await removeEditor(getDb(), tripId, userId);
  });
}

/** 管理者把廣島、曼谷範例行程加到自己名下。已有同名行程則略過。 */
export async function loadSamplesAction(): Promise<ActionResult> {
  return run(async () => {
    const actor = await getActor();
    assertAdmin(actor);
    const loaded = await loadMissingSeedsFor(getDb(), actor.userId);
    return loaded.length ? `已加入 ${loaded.length} 趟範例行程` : "範例行程已經在你的列表裡";
  });
}
