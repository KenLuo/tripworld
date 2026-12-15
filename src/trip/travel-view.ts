import type { Actor } from "@/auth/permissions";
import { listTripArrangements, type TripArrangement } from "@/bookings/bookings";
import type { Db } from "@/db/client";
import { storageConfigFromEnv } from "@/storage/s3";

import { getTripDays, getTripPlaceCards, getTripRecords, getTripTips, type TripPlaceCard, type TripRecord } from "./read";
import { tripVisitOrdinals, visitLabel } from "./visits";

export { initialDayDate, todayIn } from "./today";

// 手機閱覽頁（里程碑二 T17）的資料：整趟行程一次取出、可序列化，之後離線（T18）存在手機上用同一份。
// - 只讀；依 Actor 過濾，訪客看不到的敏感欄位不會出現在資料裡（不靠畫面隱藏）。
// - 不含座標（地圖服務條款：座標不得顯示在非 Google 地圖，快取也有期限）；地圖連結以識別碼或名稱組成。

export async function getTravelView(db: Db, actor: Actor, tripId: string, now = new Date()) {
  const data = await getTripDays(db, actor, tripId);
  if (!data) return null;
  const cards = await getTripPlaceCards(db, actor, tripId);
  const tips = await getTripTips(db, actor, tripId);
  const arrangements = await listTripArrangements(db, actor, tripId);
  // 旅途記錄（里程碑三 T26）：訪客預設拿到空陣列（T25 的讀取已過濾）。
  const records = (await getTripRecords(db, actor, tripId)) ?? [];
  const recordsOf = new Map<string, TripRecord[]>();
  for (const record of records) recordsOf.set(record.itemId, [...(recordsOf.get(record.itemId) ?? []), record]);
  // 待核對的安排還不算數，不帶出門。
  const confirmed = arrangements.list.filter((a) => a.reviewed);
  const bookingOf = new Map<string, TripArrangement>(confirmed.map((a) => [a.id, a]));

  const placeOf = (id: string | null) => {
    if (!id) return null;
    const p = data.places[id];
    return p ? { id: p.id, name: p.name, localName: p.localName, verified: p.verified, providerPlaceId: p.providerPlaceId } : null;
  };
  const describeItems = (items: (typeof data.unscheduled)[number][]) =>
    items.map((item) => ({
      id: item.id,
      kind: item.kind,
      order: item.order,
      time: item.time,
      title: item.title,
      description: item.description,
      isKey: item.isKey,
      arrival: item.arrival,
      place: placeOf(item.placeId),
      choices: (item.choicePlaceIds ?? []).flatMap((id) => placeOf(id) ?? []),
      booking: item.bookingId ? (bookingOf.get(item.bookingId) ?? null) : null,
      records: recordsOf.get(item.id) ?? [],
    }));

  let index = 0;
  const days = data.segments.flatMap((segment) =>
    segment.days.map((day) => {
      const primary = day.variants.find((v) => v.isPrimary) ?? day.variants[0];
      return {
        id: day.id,
        number: ++index,
        date: day.date,
        city: segment.city.name,
        cityDay: day.dayIndex + 1,
        weather: day.weather,
        primary: {
          id: primary?.id ?? null,
          title: primary?.title ?? null,
          localTitle: primary?.localTitle ?? null,
          summary: primary?.summary ?? null,
          items: describeItems(primary?.items ?? []),
        },
        alternates: day.variants
          .filter((v) => v !== primary)
          .map((v) => ({
            id: v.id,
            label: v.label,
            condition: v.condition,
            title: v.title,
            summary: v.summary,
            items: describeItems(v.items),
          })),
      };
    }),
  );

  // 造訪紀錄（#122）：只給登入的成員看（依本人參加過的行程推算）；分享頁的訪客一律沒有。
  const ordinals =
    actor.kind === "user" ? await tripVisitOrdinals(db, actor.userId, { id: data.trip.id, startDate: data.trip.startDate }) : new Map<string, number>();
  const visits: Record<string, string> = Object.fromEntries([...ordinals].map(([id, n]) => [id, visitLabel(n)!]).filter(([, label]) => label));

  const placeCards: Record<string, TripPlaceCard> = Object.fromEntries((cards?.places ?? []).filter((p) => p.card).map((p) => [p.placeId, p]));

  return {
    generatedAt: now.toISOString(),
    /** 登入者（離線記錄的待送佇列只送本人的，T28）；訪客為 null。 */
    viewerId: actor.kind === "user" ? actor.userId : null,
    canEdit: data.access.canEdit,
    canRecord: data.access.canRecord,
    /** 補記的「AI 整理」（#122）：要能記錄、能用 AI、能修改行程（目前只有擁有者）。 */
    canAssist: data.access.canRecord && data.access.canUseAi && data.access.canEdit,
    /** 有旅途記錄可回顧（T29）：成員一律有；訪客要擁有者開放短文或照片，且已有記錄。 */
    recordsVisible: data.access.canRecord || records.length > 0,
    /** 照片儲存空間有設定（T27）；沒有時不出現「加照片」。 */
    photosEnabled: data.access.canRecord && storageConfigFromEnv() !== null,
    trip: { id: data.trip.id, title: data.trip.title, subtitle: data.trip.subtitle, timezone: data.trip.timezone, startDate: data.trip.startDate },
    days,
    lines: data.lines,
    placeCards,
    /** 地點識別碼 → 「二訪」「三訪」；只有本人參加過的行程算數。 */
    visits,
    arrangements: confirmed,
    tips: tips?.sections ?? [],
  };
}

export type TravelView = NonNullable<Awaited<ReturnType<typeof getTravelView>>>;
export type TravelDay = TravelView["days"][number];
export type TravelItem = TravelDay["primary"]["items"][number];
