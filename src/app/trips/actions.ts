"use server";

import { redirect } from "next/navigation";

import { assertAdmin, assertCanCreateTrip } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { resolveCity } from "@/places/cities";
import { addWishesToTrip } from "@/wishes/wishes";
import { timezoneAt } from "@/places/service";
import { guessTripTimezone, isValidTimezone } from "@/places/timezones";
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

import { type ActionResult, authorize, run } from "./action-utils";

// 行程畫面的所有寫入動作。每個動作都重新讀取登入身分並經權限模組檢查，
// 不信任畫面傳來的任何身分或角色；寫入一律經由行程核心邏輯。

export type { ActionResult } from "./action-utils";

export type NewTripInput = {
  title: string;
  startDate: string;
  /** 只在城市判斷不出時區時，由使用者補選。 */
  timezone?: string;
  segments: { city: string; nights: number }[];
  /** 從願望清單勾選的條目，建立後放進「未排入」。 */
  wishIds?: string[];
};

export async function createTripAction(input: NewTripInput): Promise<ActionResult> {
  let tripId: string | undefined;
  const result = await run(async () => {
    const actor = await getActor();
    assertCanCreateTrip(actor);
    if (!input.title.trim()) throw new TripRuleError("請輸入行程名稱");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new TripRuleError("請選擇出發日期");
    const db = getDb();
    const segments = [];
    let fromCoordinates: string | undefined;
    for (const segment of input.segments) {
      const city = await resolveCity(db, segment.city, { userId: actor.userId, tripId: null });
      if (!fromCoordinates && city.location) fromCoordinates = timezoneAt(city.location);
      segments.push({ cityPlaceId: city.placeId, nights: Number(segment.nights) });
    }
    // 時區：優先依城市座標，其次依常見城市對照表，最後才用使用者補選的時區。
    const timezone =
      fromCoordinates ?? guessTripTimezone(input.segments.map((s) => s.city))?.timezone ?? input.timezone?.trim();
    if (!timezone) throw new TripRuleError("無法從城市判斷時區，請選擇目的地時區");
    if (!isValidTimezone(timezone)) throw new TripRuleError("時區格式不正確");
    tripId = await createTrip(db, actor.userId, {
      title: input.title.trim(),
      startDate: input.startDate,
      timezone,
      segments,
    });
    if (input.wishIds?.length) await addWishesToTrip(db, actor, tripId, input.wishIds);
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
    const { placeId: cityPlaceId } = await resolveCity(db, input.city, { userId: actor.userId, tripId });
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
