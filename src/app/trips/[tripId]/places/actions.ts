"use server";

import { z } from "zod";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getLodgingAdvice } from "@/ai/cards";
import { addItem, getTripView, setPlaceCover, TripRuleError, upsertTripPlace } from "@/trip/core";
import { getTripPlaceCards, type TripPlaceCard } from "@/trip/read";

import { webUrl } from "@/proposals/operations";

import { authorize, run } from "../../action-utils";

// 景點卡的手動編輯（T11）。權限：trip.edit；地點必須是這趟行程用到的。

const short = (max: number) => z.string().trim().max(max);

const cardInput = z.object({
  area: short(40),
  isMustSee: z.boolean(),
  isOptional: z.boolean(),
  blurb: short(200),
  sections: z.array(z.object({ label: short(40), body: short(2000) })).max(12),
  tips: z.array(short(200)).max(10),
  ticketInfo: short(200),
  hoursInfo: short(200),
  website: z.union([z.literal(""), webUrl]),
});

export type CardInput = z.infer<typeof cardInput>;

export async function saveCardAction(tripId: string, placeId: string, input: CardInput) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    const parsed = cardInput.safeParse(input);
    if (!parsed.success) {
      throw new TripRuleError(parsed.error.issues.some((i) => i.path[0] === "website") ? "官網網址要以 http:// 或 https:// 開頭" : "景點卡內容格式不正確");
    }
    const card = parsed.data;
    const db = getDb();
    const page = await getTripPlaceCards(db, await getActor(), tripId);
    const current = page?.places.find((p) => p.placeId === placeId);
    if (!current) throw new TripRuleError("這個地點不在這趟行程裡");

    const ticketInfo = card.ticketInfo || null;
    const hoursInfo = card.hoursInfo || null;
    // 門票與時間有改動時，以今天為取得日期（使用者自己查過）；沒改動就保留原本的日期。
    const unchanged = current.card && current.card.ticketInfo === ticketInfo && current.card.hoursInfo === hoursInfo;
    const infoFetchedAt =
      ticketInfo || hoursInfo ? (unchanged && current.card?.infoFetchedAt ? new Date(current.card.infoFetchedAt) : new Date()) : null;

    await upsertTripPlace(db, tripId, {
      placeId,
      area: card.area || null,
      isMustSee: card.isMustSee,
      isOptional: card.isOptional,
      blurb: card.blurb || null,
      sections: card.sections.filter((s) => s.label && s.body),
      tips: card.tips.filter(Boolean),
      ticketInfo,
      hoursInfo,
      infoFetchedAt,
      website: card.website || null,
      source: "user",
    });
    return "已儲存景點卡";
  });
}

/**
 * 把住宿建議裡的一家飯店加入行程：在這個城市段第一天的主行程加上「入住」項目。
 * 飯店必須是這個城市段最新一筆建議裡的；已經在行程裡的不重複加入。
 */
export async function addHotelToTripAction(tripId: string, segmentId: string, placeId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    const db = getDb();
    const advice = (await getLodgingAdvice(db, actor, tripId)).get(segmentId);
    const hotel = advice?.hotels.find((h) => h.placeId === placeId);
    if (!hotel) throw new TripRuleError("找不到這家飯店的建議，請重新整理後再試");
    const view = await getTripView(db, tripId);
    const segment = view.segments.find((s) => s.id === segmentId);
    const firstDay = segment?.days[0];
    const primary = firstDay?.variants.find((v) => v.isPrimary);
    if (!segment || !firstDay || !primary) throw new TripRuleError("找不到這個城市段");
    const inTrip = segment.days.some((d) => d.variants.some((v) => v.items.some((i) => i.placeId === placeId && i.kind === "lodging")));
    if (inTrip) throw new TripRuleError("這家飯店已經在行程裡了");
    await addItem(db, tripId, actor.userId, {
      kind: "lodging",
      lodgingAction: "check_in",
      title: `入住 ${hotel.name}`.slice(0, 120),
      description: [hotel.area, hotel.why, hotel.distanceNote].filter(Boolean).join("・").slice(0, 2000),
      time: { type: "slot", slot: "evening" },
      placeId,
      variantId: primary.id,
      source: "user",
    });
    return `已把「${hotel.name}」加入 ${firstDay.date} 的行程`;
  });
}

/** 每日畫面在原頁面打開景點卡用：讀取一個地點的景點卡（需要檢視權限）。 */
export async function getPlaceCardAction(tripId: string, placeId: string): Promise<{ place: TripPlaceCard | null; canEdit: boolean; canUseAi: boolean }> {
  const page = await getTripPlaceCards(getDb(), await getActor(), tripId);
  if (!page) return { place: null, canEdit: false, canUseAi: false };
  return { place: page.places.find((p) => p.placeId === placeId) ?? null, ...page.access };
}

/** 景點卡改用自己拍的照片，或傳 null 改回示意圖（里程碑三 T29）。照片必須是在這個地點拍的（core 檢查）。 */
export async function setPlaceCoverAction(tripId: string, placeId: string, photoId: string | null) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    const ids = z.object({ placeId: z.uuid(), photoId: z.uuid().nullable() }).safeParse({ placeId, photoId });
    if (!ids.success) throw new TripRuleError("照片的格式不正確");
    await setPlaceCover(getDb(), tripId, ids.data.placeId, ids.data.photoId);
    return photoId ? "已改用這張照片" : "已改回示意圖";
  });
}
