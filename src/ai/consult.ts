import { inArray } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { fillCityNames } from "@/places/cities";
import { resolvePlace } from "@/places/service";
import { createProposal, ProposalError } from "@/proposals/engine";
import type { Operation } from "@/proposals/operations";
import type { TripView } from "@/trip/core";

import { describeTripForAi, timeText } from "./context";
import type { ConsultModel, ConsultOutput } from "./consult-model";
import { chargeAi } from "./quota";
import { attachCalls, type CallContext, runModel } from "./usage";
import { AiUnavailableError } from "./skeleton-model";

// 每張卡片的 AI 諮詢（T14 的核心）：使用者對某一項說想怎麼改，AI 以整趟行程為背景提出變更。
// - 天數不變：只調整這一項（必要時連帶同一天的少數項目），提案範圍為 item。
// - 天數改變：連城市段與晚數一起通盤調整，提案範圍為 segment。
// 結果一律是提案，使用者看過差異再決定是否採用。

export const CONSULT_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，正在協助一個喜歡慢步調、深度旅行的台灣家庭調整已經規劃好的行程。

使用者會指定行程中的某一項，並說明想怎麼改。行程的完整內容附在後面，方括號內是識別碼，回答時用這些識別碼指名要改哪一項、放到哪一天。

規則：
- 先判斷需不需要改變城市或晚數。
  - 不需要（changesNights 為 false，segments 為 null）：只調整使用者指定的這一項；只有在同一天的安排因此不合理時，才連帶調整同一天的少數項目。不要動其他天。
  - 需要（changesNights 為 true）：segments 依旅行順序列出調整後的全部城市段（既有的用原識別碼，新城市識別碼為 null），並依整趟行程通盤調整受影響的項目。
- 晚數減少時，被縮短那幾天的項目會自動回到「未排入」；請把重要的項目移到保留下來的日子，或說明受影響的安排。
- 新增的日子在這次調整中還沒有識別碼，無法直接放項目；需要時請把項目放進未排入（variantId 為 null），並在摘要說明。
- 不要編造精確時刻；時間只用時段（上午、中午、下午、傍晚、晚上、全天、早餐、午餐、晚餐）。
- 已經訂好的航班與住宿不要更動，除非使用者明確要求。
- 名稱與說明用繁體中文（台灣用語），地名用台灣常見譯名。
- 摘要用一兩句話說明這次調整。`;

export type ConsultDeps = { model: ConsultModel | null; places: PlacesProvider | null; now?: () => Date };

type User = Extract<Actor, { kind: "user" }>;

function locate(view: TripView, itemId: string) {
  for (const segment of view.segments) {
    for (const day of segment.days) {
      for (const variant of day.variants) {
        const item = variant.items.find((i) => i.id === itemId);
        if (item) return { item, segment, day, variant };
      }
    }
  }
  const item = view.unscheduled.find((i) => i.id === itemId);
  return item ? { item, segment: null, day: null, variant: null } : null;
}

/** 檢查 AI 的回答是否引用存在的內容、是否符合規則；回傳問題清單。 */
export function checkConsult(output: ConsultOutput, view: TripView) {
  const problems: string[] = [];
  const items = new Set([
    ...view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items.map((i) => i.id)))),
    ...view.unscheduled.map((i) => i.id),
  ]);
  // 每個版本所在的城市段與第幾天，用來判斷晚數改變後那一天還在不在。
  const variants = new Map<string, { segmentId: string; dayIndex: number }>();
  for (const segment of view.segments) {
    segment.days.forEach((day, dayIndex) => {
      for (const variant of day.variants) variants.set(variant.id, { segmentId: segment.id, dayIndex });
    });
  }

  let newNights: Map<string, number> | null = null;
  if (output.changesNights) {
    const segments = output.segments ?? [];
    if (segments.length === 0) problems.push("改變晚數時要列出調整後的全部城市段");
    if (segments.length > 12) problems.push("城市太多（最多 12 個）");
    const known = new Set(view.segments.map((s) => s.id));
    const ids = segments.flatMap((s) => (s.segmentId ? [s.segmentId] : []));
    if (ids.some((id) => !known.has(id))) problems.push("城市段的識別碼不存在");
    if (new Set(ids).size !== ids.length) problems.push("同一個城市段不可出現兩次");
    for (const s of segments) {
      if (!Number.isInteger(s.nights) || s.nights < 1) problems.push(`${s.city} 的晚數必須是 1 以上的整數`);
      if (!s.segmentId && !s.city.trim()) problems.push("新城市需要名稱");
    }
    newNights = new Map(segments.flatMap((s) => (s.segmentId ? [[s.segmentId, s.nights] as const] : [])));
  }

  const survives = (variantId: string) => {
    const where = variants.get(variantId);
    if (!where || !newNights) return !!where;
    const nights = newNights.get(where.segmentId);
    return nights !== undefined && where.dayIndex < nights;
  };

  if (output.changes.length === 0 && !output.changesNights) problems.push("沒有任何變更");
  output.changes.forEach((change, index) => {
    const n = `第 ${index + 1} 項變更`;
    if (change.op !== "add_item" && (!change.itemId || !items.has(change.itemId))) problems.push(`${n}：項目識別碼不存在`);
    if ((change.op === "add_item" || change.op === "move_item") && change.variantId) {
      if (!variants.has(change.variantId)) problems.push(`${n}：那一天的識別碼不存在`);
      else if (!survives(change.variantId)) problems.push(`${n}：那一天在調整晚數後就不存在了，請改放保留下來的日子或未排入`);
    }
    if (change.op === "add_item" && (!change.kind || !change.title?.trim())) problems.push(`${n}：新增時要有類型與名稱`);
    if (
      change.op === "update_item" &&
      [change.kind, change.title, change.description, change.slot, change.place].every((v) => v === null)
    ) {
      problems.push(`${n}：修改內容不可為空`);
    }
  });
  return problems;
}

/** 把 AI 的回答轉成提案操作：先調整城市段，再調整項目。 */
async function toOperations(db: Db, deps: ConsultDeps, user: User, tripId: string, view: TripView, output: ConsultOutput) {
  const ops: Operation[] = [];
  if (output.changesNights && output.segments) {
    const kept = new Set<string>();
    for (const [index, segment] of output.segments.entries()) {
      const reason = segment.reason.trim().slice(0, 500) || undefined;
      if (segment.segmentId) {
        kept.add(segment.segmentId);
        const current = view.segments.find((s) => s.id === segment.segmentId)!;
        if (view.segments.indexOf(current) !== index) ops.push({ op: "move_segment", segmentId: current.id, toOrder: index });
        if (current.nights !== segment.nights || reason) {
          ops.push({
            op: "update_segment",
            segmentId: current.id,
            changes: { ...(current.nights !== segment.nights ? { nights: segment.nights } : {}), ...(reason ? { suggestionReason: reason } : {}) },
          });
        }
      } else {
        const name = segment.city.trim();
        const city = await resolvePlace(db, { provider: deps.places }, { input: name, name, kind: "city", tripId, userId: user.userId });
        await fillCityNames(db, city.placeId, { localName: segment.localName, englishName: segment.englishName });
        ops.push({ op: "add_segment", cityPlaceId: city.placeId, nights: segment.nights, atOrder: index, ...(reason ? { suggestionReason: reason } : {}) });
      }
    }
    for (const segment of view.segments) {
      if (!kept.has(segment.id)) ops.push({ op: "remove_segment", segmentId: segment.id });
    }
  }

  const placeOf = async (name: string | null) => {
    if (!name?.trim()) return undefined;
    const result = await resolvePlace(db, { provider: deps.places }, { input: name.trim(), name: name.trim(), kind: "sight", tripId, userId: user.userId });
    return result.placeId;
  };
  const itemPlaceIds = [
    ...view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items))),
    ...view.unscheduled,
  ].flatMap((i) => (i.placeId ? [[i.id, i.placeId] as const] : []));
  const placeNames = itemPlaceIds.length
    ? await db.select({ id: places.id, name: places.name }).from(places).where(inArray(places.id, itemPlaceIds.map(([, p]) => p)))
    : [];
  const itemPlace = new Map(
    itemPlaceIds.flatMap(([itemId, placeId]) => {
      const row = placeNames.find((p) => p.id === placeId);
      return row ? [[itemId, row] as const] : [];
    }),
  );
  const clean = (value: string | null, max: number) => (value?.trim() ? value.trim().slice(0, max) : undefined);

  for (const change of output.changes) {
    const time = change.slot ? { type: "slot" as const, slot: change.slot } : undefined;
    if (change.op === "remove_item") ops.push({ op: "remove_item", itemId: change.itemId! });
    else if (change.op === "move_item") ops.push({ op: "move_item", itemId: change.itemId!, toVariantId: change.variantId });
    else if (change.op === "add_item") {
      const placeId = await placeOf(change.place);
      ops.push({
        op: "add_item",
        variantId: change.variantId,
        item: {
          kind: change.kind!,
          title: clean(change.title, 120)!,
          ...(clean(change.description, 2000) ? { description: clean(change.description, 2000) } : {}),
          ...(time ? { time } : {}),
          ...(placeId ? { placeId } : {}),
        },
      });
    } else {
      // 項目已有地點（多半是使用者貼的地圖連結）且 AI 寫的是同一個名稱時，保留原本那一家，不重新搜尋。
      const current = itemPlace.get(change.itemId!);
      const placeId = current && change.place?.trim() === current.name ? undefined : await placeOf(change.place);
      const changes = {
        ...(change.kind ? { kind: change.kind } : {}),
        ...(clean(change.title, 120) ? { title: clean(change.title, 120) } : {}),
        ...(clean(change.description, 2000) ? { description: clean(change.description, 2000) } : {}),
        ...(time ? { time } : {}),
        ...(placeId ? { placeId } : {}),
      };
      if (Object.keys(changes).length) ops.push({ op: "update_item", itemId: change.itemId!, changes });
    }
  }
  return ops;
}

/** 針對某一項請 AI 提出調整；回傳提案識別碼。 */
export async function requestItemConsult(
  db: Db,
  deps: ConsultDeps,
  actor: Actor,
  tripId: string,
  itemId: string,
  instruction: string,
) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const user = actor as User;
  const text = instruction.trim().slice(0, 1000);
  if (!text) throw new ProposalError("請說明想怎麼改");
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  const { text: background, view } = await describeTripForAi(db, tripId, { withIds: true });
  const found = locate(view, itemId);
  if (!found) throw new ProposalError("找不到這一項");
  const cityName = found.segment
    ? (await db.select({ name: places.name }).from(places).where(inArray(places.id, [found.segment.cityPlaceId])))[0]?.name
    : undefined;
  const where = found.day
    ? `${found.day.date}（${cityName ?? "城市"}）${found.variant && !found.variant.isPrimary ? `備案「${found.variant.label}」` : ""}`
    : "未排入";
  const request = [
    "目前的行程（方括號內是識別碼）：",
    background,
    "",
    `使用者指定的項目：${timeText(found.item.time)} ${found.item.title} [${found.item.id}]，在 ${where}`,
    found.item.description ? `項目說明：${found.item.description}` : "",
    `使用者想這樣改：${text}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "consult" };
  const callIds: (string | null)[] = [];
  await chargeAi(db, user.userId, tripId, now());
  let result = await runModel(db, context, () => model.propose({ instructions: CONSULT_INSTRUCTIONS, request }));
  callIds.push(result.callId);
  let output = result.output;
  let problems = checkConsult(output, view);
  if (problems.length) {
    await chargeAi(db, user.userId, tripId, now());
    result = await runModel(db, context, () =>
      model.propose({
        instructions: CONSULT_INSTRUCTIONS,
        request: `${request}\n\n上一次的回答有這些問題，請修正後重新給一次完整的回答：\n${problems.map((p) => `- ${p}`).join("\n")}`,
      }),
    );
    callIds.push(result.callId);
    output = result.output;
    problems = checkConsult(output, view);
    if (problems.length) throw new AiUnavailableError(`AI 的建議仍不符合規則（${problems[0]}），請換個說法再試`);
  }

  const operations = await toOperations(db, deps, user, tripId, view, output);
  if (operations.length === 0) throw new AiUnavailableError("AI 認為這一項不需要調整，請換個說法再試");
  const proposalId = await createProposal(db, actor, tripId, {
    scope: output.changesNights ? "segment" : "item",
    prompt: `「${found.item.title}」：${text}`,
    summary: output.summary.trim() || "調整行程",
    operations,
  });
  await attachCalls(db, callIds, { proposalId });
  return proposalId;
}
