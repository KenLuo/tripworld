"use server";

import { z } from "zod";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { TripRuleError, upsertTripPlace } from "@/trip/core";
import { getTripPlaceCards } from "@/trip/read";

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
});

export type CardInput = z.infer<typeof cardInput>;

export async function saveCardAction(tripId: string, placeId: string, input: CardInput) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    const parsed = cardInput.safeParse(input);
    if (!parsed.success) throw new TripRuleError("景點卡內容格式不正確");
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
      source: "user",
    });
    return "已儲存景點卡";
  });
}
