import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { lodgingAdvice, places } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { createProposal, ProposalError } from "@/proposals/engine";
import { type Operation, webUrl } from "@/proposals/operations";
import { getTripView, TripRuleError } from "@/trip/core";
import { getTripPlaceCards } from "@/trip/read";

import { AiUnavailableError } from "./claude";
import type { CardsModel, CardsOutput, LodgingOutput } from "./cards-model";
import { describeTripForAi } from "./context";
import { assertSearchQuota, chargeAi } from "./quota";
import { attachCalls, type CallContext, runModel } from "./usage";

// T15：AI 景點卡與住宿建議。
// - 景點卡：為還沒有景點卡的地點寫卡；門票與開放時間以網路搜尋查詢，附取得日期。結果是提案。
// - 住宿建議：依城市段建議住宿區域與候選飯店（經地點服務對應），不顯示即時價格。
//   住宿建議是參考資料，不是行程內容，存在 lodging_advice；要住哪一家仍由使用者決定。

export const CARDS_INSTRUCTIONS = `你是一位資深的旅遊作家與自助旅行顧問，替一個喜歡慢步調、深度旅行的台灣家庭寫景點卡。

每張景點卡包含：區域標籤、是否必訪、一句話簡介、二到四段介紹（看點、歷史、怎麼逛等）、二到四個實用小撇步、門票、開放時間與公休日。

規則：
- 門票與開放時間請用網路搜尋查官方網站或可靠來源，寫成簡短的一行；查不到或不確定就填 null，不要猜。
- 官方網站：填搜尋確認過的官方網址（完整的 https:// 網址）；沒有官網或不確定就填 null，不要填旅遊網站或維基百科。
- 介紹要具體、有畫面，避免空泛的形容詞；小撇步要實用（避開人潮的時段、怎麼買票、附近順遊）。
- 餐廳與市場也可以寫卡：介紹招牌、氣氛、點餐方式。
- 全部用繁體中文（台灣用語），地名用台灣常見譯名。
- 用 save_place_cards 工具一次回報所有景點卡，placeId 用題目給的方括號識別碼。`;

export const LODGING_INSTRUCTIONS = `你是一位資深的自助旅行顧問，替一個喜歡慢步調、深度旅行的台灣家庭建議住宿。

規則：
- 先建議二到三個適合住的區域：交通方便、晚上安全舒適、離這趟行程的景點近；說明要注意的地方（坡道、吵雜、離車站遠）。
- 再推薦四到六家候選飯店，分散在建議的區域，附推薦理由、大致價位帶、到主要景點或車站的距離。
- 請用網路搜尋確認飯店仍在營業、位置正確；不要寫即時價格或空房。
- 考慮同行者、季節與行程的步調（例如有長輩就避開陡坡）。
- 全部用繁體中文（台灣用語），飯店名稱附英文或當地名稱方便查詢。
- 用 save_lodging_advice 工具回報。`;

export type CardsDeps = { model: CardsModel | null; places: PlacesProvider | null; now?: () => Date };

type User = Extract<Actor, { kind: "user" }>;

export const MAX_CARDS_PER_REQUEST = 8;

const clip = (value: string | null | undefined, max: number) => (value?.trim() ? value.trim().slice(0, max) : undefined);

export function checkCards(output: CardsOutput, targets: Set<string>) {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const card of output.cards) {
    if (!targets.has(card.placeId)) problems.push(`識別碼 ${card.placeId} 不在要寫的地點裡`);
    if (seen.has(card.placeId)) problems.push("同一個地點寫了兩張卡");
    seen.add(card.placeId);
    if (!card.blurb.trim()) problems.push("每張卡都要有一句話簡介");
    if (!card.sections.some((s) => s.label.trim() && s.body.trim())) problems.push("每張卡至少要有一段介紹");
  }
  const missing = [...targets].filter((id) => !seen.has(id));
  if (missing.length) problems.push(`還有 ${missing.length} 個地點沒有寫卡：${missing.join("、")}`);
  return problems;
}

/** 請 AI 為還沒有景點卡的地點寫卡（一次最多 8 個）；回傳提案識別碼。 */
export async function requestPlaceCards(db: Db, deps: CardsDeps, actor: Actor, tripId: string, onlyPlaceIds?: string[]) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const user = actor as User;
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  const page = (await getTripPlaceCards(db, actor, tripId))!;
  const candidates = page.places.filter((p) => !p.card && (!onlyPlaceIds || onlyPlaceIds.includes(p.placeId)));
  if (candidates.length === 0) throw new TripRuleError("這些地點都已經有景點卡了");
  const chosen = candidates.slice(0, MAX_CARDS_PER_REQUEST);
  const targets = new Set(chosen.map((p) => p.placeId));

  const { text: background } = await describeTripForAi(db, tripId);
  const request = [
    "行程背景：",
    background,
    "",
    `請為這 ${chosen.length} 個地點寫景點卡：`,
    ...chosen.map((p) => `- ${p.name}${p.localName && p.localName !== p.name ? `（${p.localName}）` : ""}${p.city ? `，在${p.city}` : ""}${p.dates.length ? `，排在 ${p.dates.join("、")}` : "，還沒排進日子"} [${p.placeId}]`),
  ].join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "cards" };
  const callIds: (string | null)[] = [];
  await assertSearchQuota(db, tripId);
  await chargeAi(db, user.userId, tripId, now());
  let result = await runModel(db, context, () => model.writeCards({ instructions: CARDS_INSTRUCTIONS, request }));
  callIds.push(result.callId);
  let problems = checkCards(result.output, targets);
  if (problems.length) {
    await chargeAi(db, user.userId, tripId, now());
    result = await runModel(db, context, () =>
      model.writeCards({
        instructions: CARDS_INSTRUCTIONS,
        request: `${request}\n\n上一次的回報有這些問題，請修正後重新回報全部景點卡：\n${problems.map((p) => `- ${p}`).join("\n")}`,
      }),
    );
    callIds.push(result.callId);
    problems = checkCards(result.output, targets);
    if (problems.length) throw new AiUnavailableError(`AI 的景點卡仍不符合規則（${problems[0]}），請再試一次`);
  }

  const fetchedAt = now().toISOString();
  const operations: Operation[] = result.output.cards.map((card) => {
    const ticketInfo = clip(card.ticketInfo, 200);
    const hoursInfo = clip(card.hoursInfo, 200);
    const website = webUrl.safeParse(card.website?.trim()).data;
    return {
      op: "upsert_trip_place",
      placeId: card.placeId,
      card: {
        ...(clip(card.area, 40) ? { area: clip(card.area, 40) } : {}),
        isMustSee: card.isMustSee,
        blurb: clip(card.blurb, 200)!,
        sections: card.sections
          .filter((s) => s.label.trim() && s.body.trim())
          .slice(0, 6)
          .map((s) => ({ label: s.label.trim().slice(0, 40), body: s.body.trim().slice(0, 2000) })),
        tips: card.tips.map((t) => t.trim().slice(0, 200)).filter(Boolean).slice(0, 10),
        ...(ticketInfo ? { ticketInfo } : {}),
        ...(hoursInfo ? { hoursInfo } : {}),
        ...(ticketInfo || hoursInfo ? { infoFetchedAt: fetchedAt } : {}),
        ...(website ? { website } : {}),
      },
    };
  });
  const proposalId = await createProposal(db, actor, tripId, {
    scope: "item",
    prompt: `為 ${chosen.length} 個地點寫景點卡`,
    summary: `景點卡：${chosen.map((p) => p.name).join("、")}`.slice(0, 500),
    operations,
  });
  await attachCalls(db, callIds, { proposalId });
  return { proposalId, remaining: candidates.length - chosen.length };
}

// ---------- 住宿建議 ----------

export const lodgingContentSchema = z.object({
  summary: z.string(),
  areas: z.array(z.object({ name: z.string(), why: z.string(), caveat: z.string() })),
  hotels: z.array(
    z.object({
      placeId: z.uuid(),
      name: z.string(),
      area: z.string(),
      why: z.string(),
      priceBand: z.enum(["budget", "mid", "upscale", "luxury"]),
      distanceNote: z.string(),
    }),
  ),
});
export type LodgingContent = z.infer<typeof lodgingContentSchema>;

export function checkLodging(output: LodgingOutput) {
  const problems: string[] = [];
  if (output.areas.length === 0) problems.push("至少建議一個住宿區域");
  if (output.areas.length > 4) problems.push("住宿區域最多 4 個");
  if (output.hotels.length === 0) problems.push("至少推薦一家飯店");
  if (output.hotels.length > 8) problems.push("候選飯店最多 8 家");
  if (output.hotels.some((h) => !h.name.trim())) problems.push("飯店要有名稱");
  return problems;
}

/** 請 AI 建議某個城市段的住宿區域與候選飯店；存成最新的一筆建議並回傳。 */
export async function requestLodgingAdvice(db: Db, deps: CardsDeps, actor: Actor, tripId: string, segmentId: string, preferences = "") {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const user = actor as User;
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  const view = await getTripView(db, tripId);
  const segment = view.segments.find((s) => s.id === segmentId);
  if (!segment) throw new ProposalError("找不到這個城市段");
  const [cityRow] = await db.select({ name: places.name }).from(places).where(eq(places.id, segment.cityPlaceId));
  const city = cityRow?.name ?? "這個城市";
  const { text: background } = await describeTripForAi(db, tripId);
  const request = [
    "行程背景：",
    background,
    "",
    `請建議「${city}」這一段的住宿：${segment.days[0]?.date ?? ""} 入住，住 ${segment.nights} 晚。`,
    preferences.trim() ? `使用者的偏好：${preferences.trim().slice(0, 500)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "lodging" };
  await assertSearchQuota(db, tripId);
  await chargeAi(db, user.userId, tripId, now());
  const result = await runModel(db, context, () => model.adviseLodging({ instructions: LODGING_INSTRUCTIONS, request }));
  const problems = checkLodging(result.output);
  if (problems.length) throw new AiUnavailableError(`AI 的住宿建議不符合規則（${problems[0]}），請再試一次`);

  const hotels = [];
  for (const hotel of result.output.hotels) {
    const name = hotel.name.trim().slice(0, 120);
    const place = await resolvePlace(db, { provider: deps.places }, { input: `${name} ${city}`, name, kind: "hotel", tripId, userId: user.userId });
    hotels.push({
      placeId: place.placeId,
      name,
      area: hotel.area.trim().slice(0, 60),
      why: hotel.why.trim().slice(0, 500),
      priceBand: hotel.priceBand,
      distanceNote: hotel.distanceNote.trim().slice(0, 200),
    });
  }
  const content: LodgingContent = {
    summary: result.output.summary.trim().slice(0, 500),
    areas: result.output.areas.map((a) => ({ name: a.name.trim().slice(0, 60), why: a.why.trim().slice(0, 500), caveat: a.caveat.trim().slice(0, 300) })),
    hotels,
  };
  await db.insert(lodgingAdvice).values({ tripId, segmentId, content, requestedBy: user.userId, createdAt: now() });
  return content;
}

/** 每個城市段最新的住宿建議（需要檢視權限）。 */
export async function getLodgingAdvice(db: Db, actor: Actor, tripId: string) {
  await assertCanOnTrip(db, actor, tripId, "trip.view");
  const rows = await db.select().from(lodgingAdvice).where(eq(lodgingAdvice.tripId, tripId)).orderBy(desc(lodgingAdvice.createdAt));
  const latest = new Map<string, { content: LodgingContent; createdAt: Date }>();
  for (const row of rows) {
    if (latest.has(row.segmentId)) continue;
    const parsed = lodgingContentSchema.safeParse(row.content);
    if (parsed.success) latest.set(row.segmentId, { content: parsed.data, createdAt: row.createdAt });
  }
  const view = latest.size ? await getTripView(db, tripId) : null;
  const lodgingInTrip = new Set(
    view?.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items.filter((i) => i.kind === "lodging" && i.placeId).map((i) => `${s.id}:${i.placeId}`)))) ?? [],
  );
  const placeIds = [...latest.values()].flatMap((a) => a.content.hotels.map((h) => h.placeId));
  const placeRows = placeIds.length
    ? await db
        .select({ id: places.id, verification: places.verification, provider: places.provider, providerPlaceId: places.providerPlaceId })
        .from(places)
        .where(inArray(places.id, placeIds))
    : [];
  return new Map(
    [...latest.entries()].map(([segmentId, advice]) => [
      segmentId,
      {
        createdAt: advice.createdAt.toISOString(),
        summary: advice.content.summary,
        areas: advice.content.areas,
        hotels: advice.content.hotels.map((h) => {
          const place = placeRows.find((p) => p.id === h.placeId);
          return {
            ...h,
            verified: place?.verification === "verified",
            providerPlaceId: place?.provider === "google" ? (place.providerPlaceId ?? null) : null,
            /** 已經以住宿項目加入這個城市段。 */
            inTrip: lodgingInTrip.has(`${segmentId}:${h.placeId}`),
          };
        }),
      },
    ]),
  );
}

export type LodgingAdviceView = NonNullable<ReturnType<Awaited<ReturnType<typeof getLodgingAdvice>>["get"]>>;
