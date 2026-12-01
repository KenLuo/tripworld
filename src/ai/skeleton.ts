import { and, desc, eq, inArray } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, proposals, wishItems } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { fillCityNames } from "@/places/cities";
import { resolvePlace } from "@/places/service";
import { createProposal, ProposalError } from "@/proposals/engine";
import type { Operation } from "@/proposals/operations";
import { getTripView } from "@/trip/core";

import { describeTripForAi } from "./context";
import { chargeAi } from "./quota";
import { attachCalls, type CallContext, runModel } from "./usage";
import { AiUnavailableError, type SkeletonModel, type SkeletonOutput } from "./skeleton-model";

// AI 骨架提案（T13）：依總晚數、想去的城市、願望清單與偏好，請 AI 分配城市段與晚數，
// 每段附建議晚數範圍、理由與段間交通。AI 的結果不直接寫入行程，而是轉成「提案」，
// 由使用者在「AI 提案」分頁檢視差異後決定是否採用。

export const SKELETON_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，替一個喜歡慢步調、深度旅行的台灣家庭安排「城市與天數」的骨架。

規則：
- 只決定要住哪些城市、依什麼順序、各住幾晚；不要排每天的行程。
- 城市段的定義是「換住宿」；可以當日來回的地方不要獨立成一段，寫進所屬城市的理由裡。
- 各段晚數加總必須剛好等於使用者給的總晚數。
- 每一段都要寫理由（兩三句）：為什麼值得住這麼久、可以當日來回去哪裡、季節或節慶的考量。
- 每一段都要給建議晚數範圍（下限到上限），本段的晚數通常落在範圍內。
- 交通：寫從上一個城市過來的主要交通方式與大約時間，例如「火車約 3 小時」。不要編造班次或精確時刻；不確定就寫大約。第一個城市的交通填 null。
- 盡量避免頻繁換住宿；除非使用者要求，一個城市至少住兩晚。
- 城市名稱用繁體中文（台灣用語）。
- 摘要用一句話說明這個分配的想法。

如果行程已經有規劃（每日項目、航班、住宿），把它們當作背景與既定條件：
- 已經排了很多每日項目或訂了住宿的城市，除非使用者要求，否則保留，晚數也盡量維持。
- 航班日期已定時，總晚數以使用者給的為準，不要自行改變出發與回程。
- 如果你縮短或移除某個城市，那幾天已排的項目會回到「未排入」；請在該城市或下一個城市的理由中說明哪些安排受影響。
- 已排的景點代表使用者的興趣，安排其他城市時可以參考。`;

export type SkeletonInput = {
  /** 總晚數；未提供時用行程目前的總晚數。 */
  totalNights?: number;
  /** 想去的城市（可留空，由 AI 依行程目前的城市與願望清單決定）。 */
  cities?: string[];
  /** 偏好與限制，例如「不想每天換飯店」「想看海」。 */
  preferences?: string;
  /** 要求與先前提案不同的另一種分配。 */
  alternative?: boolean;
};

export type SkeletonDeps = { model: SkeletonModel | null; places: PlacesProvider | null; now?: () => Date };

type User = Extract<Actor, { kind: "user" }>;

/** 檢查 AI 的分配是否合格；回傳問題清單（空陣列代表合格）。 */
export function checkSkeleton(output: SkeletonOutput, totalNights: number) {
  const problems: string[] = [];
  const segments = output.segments;
  if (segments.length === 0) problems.push("至少要有一個城市");
  if (segments.length > 12) problems.push("城市太多（最多 12 個）");
  const names = segments.map((s) => s.city.trim());
  if (names.some((n) => !n)) problems.push("城市名稱不可為空");
  if (new Set(names).size !== names.length) problems.push("同一個城市不可出現兩次，請合併");
  for (const s of segments) {
    if (!Number.isInteger(s.nights) || s.nights < 1) problems.push(`${s.city} 的晚數必須是 1 以上的整數`);
    if (s.suggestedNightsMin < 1 || s.suggestedNightsMin > s.suggestedNightsMax) {
      problems.push(`${s.city} 的建議晚數範圍不正確`);
    }
    if (!s.reason.trim()) problems.push(`${s.city} 缺少理由`);
  }
  const sum = segments.reduce((acc, s) => acc + s.nights, 0);
  if (sum !== totalNights) problems.push(`各城市晚數加總是 ${sum}，必須剛好是 ${totalNights}`);
  return problems;
}

function buildRequest(context: {
  title: string;
  startDate: string;
  totalNights: number;
  background: string;
  current: { city: string; nights: number }[];
  cities: string[];
  wishes: string[];
  preferences: string;
  previous: string[];
}) {
  const lines = [
    `行程：${context.title}`,
    `出發日：${context.startDate}`,
    `總晚數：${context.totalNights}（各城市晚數加總必須剛好是這個數字）`,
    `目前的安排：${context.current.map((c) => `${c.city} ${c.nights} 晚`).join("、") || "尚未安排"}`,
    "",
    "目前已規劃的內容（背景資料）：",
    context.background,
    "",
  ];
  if (context.cities.length) lines.push(`想去的城市：${context.cities.join("、")}`);
  if (context.wishes.length) lines.push(`願望清單裡想去的地方（可據此選城市）：${context.wishes.join("、")}`);
  if (context.preferences) lines.push(`偏好與限制：${context.preferences}`);
  if (context.previous.length) {
    lines.push(
      `先前已提過的分配（這次請提出明顯不同的另一種分配，例如不同的城市組合、順序或晚數比重）：\n${context.previous.map((p) => `- ${p}`).join("\n")}`,
    );
  }
  return lines.join("\n");
}

/** 把 AI 的分配轉成提案操作：保留的城市調整晚數與建議，新城市加入，排好順序後移除不要的城市。 */
export function skeletonOperations(
  current: { id: string; cityPlaceId: string }[],
  plan: { cityPlaceId: string; nights: number; min: number; max: number; reason: string; arrival: SkeletonOutput["segments"][number]["arrival"] }[],
): Operation[] {
  const ops: Operation[] = [];
  const used = new Set<string>();
  const arrivalOf = (a: SkeletonOutput["segments"][number]["arrival"], index: number) =>
    index === 0 || !a ? undefined : { legs: [{ mode: a.mode }], ...(a.note.trim() ? { note: a.note.trim() } : {}) };

  plan.forEach((target, index) => {
    const existing = current.find((s) => s.cityPlaceId === target.cityPlaceId && !used.has(s.id));
    const arrival = arrivalOf(target.arrival, index);
    if (existing) {
      used.add(existing.id);
      ops.push({ op: "move_segment", segmentId: existing.id, toOrder: index });
      ops.push({
        op: "update_segment",
        segmentId: existing.id,
        changes: {
          nights: target.nights,
          suggestedNightsMin: target.min,
          suggestedNightsMax: target.max,
          suggestionReason: target.reason,
          arrival: arrival ?? null,
        },
      });
    } else {
      ops.push({
        op: "add_segment",
        cityPlaceId: target.cityPlaceId,
        nights: target.nights,
        atOrder: index,
        suggestedNightsMin: target.min,
        suggestedNightsMax: target.max,
        suggestionReason: target.reason,
        ...(arrival ? { arrival } : {}),
      });
    }
  });
  for (const segment of current) {
    if (!used.has(segment.id)) ops.push({ op: "remove_segment", segmentId: segment.id });
  }
  return ops;
}

export async function requestSkeletonProposal(db: Db, deps: SkeletonDeps, actor: Actor, tripId: string, input: SkeletonInput) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const user = actor as User;
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  const view = await getTripView(db, tripId);
  const cityRows = view.segments.length
    ? await db
        .select({ id: places.id, name: places.name })
        .from(places)
        .where(inArray(places.id, view.segments.map((seg) => seg.cityPlaceId)))
    : [];
  const cityName = (id: string) => cityRows.find((p) => p.id === id)?.name ?? "城市";
  const current = view.segments.map((s) => ({ id: s.id, cityPlaceId: s.cityPlaceId, city: cityName(s.cityPlaceId), nights: s.nights }));
  const totalNights = input.totalNights ?? view.trip.totalNights;
  if (!Number.isInteger(totalNights) || totalNights < 1 || totalNights > 90) throw new ProposalError("總晚數必須是 1 到 90 的整數");

  const wishes = await db
    .select({ rawInput: wishItems.rawInput, placeName: places.name })
    .from(wishItems)
    .leftJoin(places, eq(places.id, wishItems.placeId))
    .where(and(eq(wishItems.userId, user.userId), eq(wishItems.status, "open")))
    .limit(30);
  const previous = input.alternative
    ? (
        await db
          .select({ summary: proposals.summary })
          .from(proposals)
          .where(and(eq(proposals.tripId, tripId), eq(proposals.scope, "trip")))
          .orderBy(desc(proposals.createdAt))
          .limit(5)
      ).map((p) => p.summary)
    : [];

  const { text: background } = await describeTripForAi(db, tripId);
  const request = buildRequest({
    title: view.trip.title,
    startDate: view.trip.startDate,
    totalNights,
    background,
    current: current.map((c) => ({ city: c.city, nights: c.nights })),
    cities: (input.cities ?? []).map((c) => c.trim()).filter(Boolean).slice(0, 20),
    wishes: wishes.map((w) => w.placeName ?? w.rawInput),
    preferences: (input.preferences ?? "").trim().slice(0, 1000),
    previous,
  });

  // 呼叫 AI；不合格時附上問題再試一次（兩次都計入每日次數）。
  const context: CallContext = { userId: user.userId, tripId, feature: "skeleton" };
  const callIds: (string | null)[] = [];
  await chargeAi(db, user.userId, tripId, now());
  let result = await runModel(db, context, () => model.propose({ instructions: SKELETON_INSTRUCTIONS, request }));
  callIds.push(result.callId);
  let output = result.output;
  let problems = checkSkeleton(output, totalNights);
  if (problems.length) {
    await chargeAi(db, user.userId, tripId, now());
    result = await runModel(db, context, () =>
      model.propose({
        instructions: SKELETON_INSTRUCTIONS,
        request: `${request}\n\n上一次的分配有這些問題，請修正後重新給一次完整的分配：\n${problems.map((p) => `- ${p}`).join("\n")}`,
      }),
    );
    callIds.push(result.callId);
    output = result.output;
    problems = checkSkeleton(output, totalNights);
    if (problems.length) throw new AiUnavailableError(`AI 的分配仍不符合規則（${problems[0]}），請再試一次`);
  }

  // 城市對應到地點：與目前城市同名的直接沿用，其餘經地點服務（用量計在這趟行程）。
  const plan = [];
  for (const segment of output.segments) {
    const name = segment.city.trim();
    const same = current.find((c) => c.city === name);
    const cityPlaceId =
      same?.cityPlaceId ??
      (await resolvePlace(db, { provider: deps.places }, { input: name, name, kind: "city", tripId, userId: user.userId })).placeId;
    await fillCityNames(db, cityPlaceId, { localName: segment.localName, englishName: segment.englishName });
    plan.push({
      cityPlaceId,
      nights: segment.nights,
      min: segment.suggestedNightsMin,
      max: segment.suggestedNightsMax,
      reason: segment.reason.trim(),
      arrival: segment.arrival,
    });
  }

  const operations = skeletonOperations(current, plan);
  const allocation = output.segments.map((s) => `${s.city.trim()} ${s.nights} 晚`).join("、");
  const proposalId = await createProposal(db, actor, tripId, {
    scope: "trip",
    prompt: [input.alternative ? "換一種分配" : "", input.preferences?.trim() ?? ""].filter(Boolean).join("：") || "請 AI 建議城市與天數",
    summary: `${output.summary.trim()}（${allocation}）`,
    operations,
  });
  await attachCalls(db, callIds, { proposalId });
  return proposalId;
}
