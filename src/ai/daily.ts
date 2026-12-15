import { inArray } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { createProposal, ProposalError } from "@/proposals/engine";
import type { Operation } from "@/proposals/operations";
import { getTripView, type TripView } from "@/trip/core";
import { describeVisitsForAi, visitedPlaces } from "@/trip/visits";

import { AiUnavailableError } from "./claude";
import { describeTripForAi } from "./context";
import type { DailyModel, DailyOutput } from "./daily-model";
import { chargeAi } from "./quota";
import { attachCalls, type CallContext, runModel } from "./usage";

// 每日提案（T14）：請 AI 依整個城市段或單一天排出每日項目、如何抵達、當日標題與說明。
// - 已排好的項目一律保留（AI 只能調整它的時段，或在這幾天之間搬動）；不會刪除任何項目。
// - 可以把「未排入」的項目排進來。
// - 結果是提案，使用者看過差異、可只採用其中幾項。

export const DAILY_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，替一個喜歡慢步調、深度旅行的台灣家庭排每天的行程。

使用者會指定要排的日子（整個城市段，或其中一天）。行程的完整內容附在後面，方括號內是識別碼。

規則：
- 每一天都要列出來（用那一天的方括號識別碼），給一個簡短的當日標題與一兩句說明。
- 步調要慢：每天三到六個項目，含用餐；景點之間留走路、休息的空檔。可以安排「自由活動」。
- 抵達日與離開日要考慮移動與時差，安排輕鬆；跨日抵達的第一天尤其要少排。
- 這幾天已經排好的項目一律保留：用 existingItemId 放回它所在的那一天（照抄名稱與類型），可以調整時段，或移到要排的另一天；不要漏掉，也不要重複。
- 「未排入」裡適合的項目，用 existingItemId 排進來；不適合的不要動。
- 新項目要具體：景點、餐廳、市場、體驗；同一天的地點盡量在同一區，減少來回。
- 除了上述由確定時刻推算的銜接，不要編造精確時刻、營業時間或票價；時間只用時段（上午、中午、下午、傍晚、晚上、全天、早餐、午餐、晚餐），沒把握就留空。
- 如何抵達：寫從上一個地點怎麼去、大約多久（例如「步行約 15 分鐘」「28 號電車約 20 分鐘」）；不要編造班次。
- 每天最多一兩個重點。
- 附有「使用者以前在這些城市去過的地方」時，預設不要再排那些地方，改排沒去過的；只有特別值得再訪（例如換季景色不同、上次沒看完、經典到值得再去）才排，並在說明開頭寫「二訪：」（去過兩次寫「三訪：」，依此類推）與再訪的理由。已經排好的項目照常保留。
- 已確定的安排（航班、住宿、門票、交通票）不可更動，也不可移到別天；它們的時刻是真的。依這些時刻安排銜接：航班抵達後怎麼到市區、離開前幾點要出發去機場或車站、門票時間前後的行程，寫進相關項目的「如何抵達」或說明（由確定時刻推算的時間可以寫鐘點，例如「11:05 起飛，建議 8:30 從飯店出發」）。
- 考慮住宿的位置與季節天氣。
- 名稱與說明用繁體中文（台灣用語），地名用台灣常見譯名，必要時括號附當地名稱。`;

export type DailyDeps = { model: DailyModel | null; places: PlacesProvider | null; now?: () => Date };

/**
 * 要排的範圍：整個城市段（或其中連續幾天）、某一天的主行程，或某一天的某個備案。
 * fromDay 是城市段內的第幾天（0 起算）；dayCount 為空表示排到這一段最後一天。
 */
export type DailyTarget = { segmentId: string; fromDay?: number; dayCount?: number | null } | { dayId: string } | { variantId: string };

const inDayRange = (dayIndex: number, target: { fromDay?: number; dayCount?: number | null }) => {
  const from = target.fromDay ?? 0;
  return dayIndex >= from && (target.dayCount == null || dayIndex < from + target.dayCount);
};

type User = Extract<Actor, { kind: "user" }>;

const MAX_ITEMS_PER_DAY = 15;

/** 要排的日子（每天的主行程）、這幾天已排的項目、未排入的項目。 */
export function dailyScope(view: TripView, target: DailyTarget) {
  // 「primary」是這次要排的版本：一般是主行程；排備案時換成那個備案。
  const days = view.segments.flatMap((segment) =>
    segment.days.map((day) => ({
      segment,
      day,
      primary:
        ("variantId" in target ? day.variants.find((v) => v.id === target.variantId) : undefined) ??
        day.variants.find((v) => v.isPrimary) ??
        day.variants[0],
    })),
  );
  const chosen =
    "segmentId" in target
      ? days.filter((d) => d.segment.id === target.segmentId && inDayRange(d.day.dayIndex, target))
      : "dayId" in target
        ? days.filter((d) => d.day.id === target.dayId)
        : days.filter((d) => d.primary.id === target.variantId);
  if (chosen.length === 0) throw new ProposalError("找不到要排的日子");
  return {
    days: chosen,
    existing: new Map(chosen.flatMap((d) => d.primary.items.map((item) => [item.id, { item, variantId: d.primary.id }] as const))),
    unscheduled: new Map(view.unscheduled.map((item) => [item.id, item])),
  };
}

type Scope = ReturnType<typeof dailyScope>;

/** 檢查 AI 的安排；回傳問題清單。 */
export function checkDaily(output: DailyOutput, scope: Scope) {
  const problems: string[] = [];
  const targets = new Set(scope.days.map((d) => d.primary.id));
  const seenDays = new Set<string>();
  const used = new Set<string>();
  for (const day of output.days) {
    if (!targets.has(day.variantId)) {
      problems.push(`日子的識別碼 ${day.variantId} 不在要排的範圍內`);
      continue;
    }
    if (seenDays.has(day.variantId)) problems.push("同一天出現兩次");
    seenDays.add(day.variantId);
    if (!day.title.trim()) problems.push("每一天都要有標題");
    if (day.items.length > MAX_ITEMS_PER_DAY) problems.push(`一天最多 ${MAX_ITEMS_PER_DAY} 個項目`);
    for (const item of day.items) {
      if (item.existingItemId) {
        if (!scope.existing.has(item.existingItemId) && !scope.unscheduled.has(item.existingItemId)) {
          problems.push(`項目識別碼 ${item.existingItemId} 不存在或不在範圍內`);
        }
        if (used.has(item.existingItemId)) problems.push("同一個既有項目不可排兩次");
        const current = scope.existing.get(item.existingItemId);
        if (current?.item.bookingId && current.variantId !== day.variantId) {
          problems.push(`「${current.item.title}」是已確定的安排，不可移到其他天`);
        }
        used.add(item.existingItemId);
      } else if (!item.title.trim()) {
        problems.push("新項目要有名稱");
      }
    }
  }
  const missing = scope.days.filter((d) => !seenDays.has(d.primary.id));
  if (missing.length) problems.push(`漏了 ${missing.map((d) => d.day.date).join("、")}`);
  const dropped = [...scope.existing.keys()].filter((id) => !used.has(id));
  if (dropped.length) problems.push(`這幾天已排的項目要保留：${dropped.map((id) => scope.existing.get(id)!.item.title).join("、")}`);
  return problems;
}

const clean = (value: string | null | undefined, max: number) => (value?.trim() ? value.trim().slice(0, max) : undefined);

/** 把 AI 的安排轉成提案操作。 */
async function toOperations(db: Db, deps: DailyDeps, user: User, tripId: string, scope: Scope, output: DailyOutput, cityNames: Map<string, string>) {
  const ops: Operation[] = [];
  for (const day of output.days) {
    const target = scope.days.find((d) => d.primary.id === day.variantId)!;
    const title = clean(day.title, 120);
    const summary = clean(day.summary, 2000);
    if ((title && title !== target.primary.title) || (summary && summary !== target.primary.summary)) {
      ops.push({ op: "update_variant", variantId: day.variantId, changes: { ...(title ? { title } : {}), ...(summary ? { summary } : {}) } });
    }
    const city = cityNames.get(target.segment.cityPlaceId) ?? "";
    for (const item of day.items) {
      const time = item.slot ? { type: "slot" as const, slot: item.slot } : undefined;
      if (item.existingItemId) {
        const current = scope.existing.get(item.existingItemId);
        if (!current || current.variantId !== day.variantId) {
          ops.push({ op: "move_item", itemId: item.existingItemId, toVariantId: day.variantId });
        }
        const before = current?.item ?? scope.unscheduled.get(item.existingItemId)!;
        const sameTime = before.time?.type === "slot" && time && before.time.slot === time.slot;
        // 已有鐘點的項目是使用者定的，不改成時段。
        if (time && !sameTime && before.time?.type !== "clock") {
          ops.push({ op: "update_item", itemId: item.existingItemId, changes: { time } });
        }
        continue;
      }
      const placeName = clean(item.place, 120);
      const placeId = placeName
        ? (await resolvePlace(db, { provider: deps.places }, { input: city ? `${placeName} ${city}` : placeName, name: placeName, kind: "sight", tripId, userId: user.userId })).placeId
        : undefined;
      const note = clean(item.arrival?.note, 300);
      ops.push({
        op: "add_item",
        variantId: day.variantId,
        item: {
          kind: item.kind,
          title: clean(item.title, 120)!,
          ...(clean(item.description, 2000) ? { description: clean(item.description, 2000) } : {}),
          ...(time ? { time } : {}),
          ...(item.isKey ? { isKey: true } : {}),
          ...(placeId ? { placeId } : {}),
          ...(item.arrival ? { arrival: { legs: [{ mode: item.arrival.mode }], ...(note ? { note } : {}) } } : {}),
        },
      });
    }
  }
  return ops;
}

/** 請 AI 排整個城市段或單一天；回傳提案識別碼。 */
export async function requestDailyProposal(
  db: Db,
  deps: DailyDeps,
  actor: Actor,
  tripId: string,
  target: DailyTarget,
  preferences = "",
  options: { priorProposals?: string } = {},
) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const user = actor as User;
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  const view = await getTripView(db, tripId);
  const scope = dailyScope(view, target);
  const { text: background } = await describeTripForAi(db, tripId, { withIds: true });
  const cityRows = await db
    .select({ id: places.id, name: places.name })
    .from(places)
    .where(inArray(places.id, [...new Set(scope.days.map((d) => d.segment.cityPlaceId))]));
  const cityNames = new Map(cityRows.map((c) => [c.id, c.name]));
  // 這位使用者以前在這幾個城市去過的地方（#122），不含這一趟自己。
  const visits = describeVisitsForAi(
    await visitedPlaces(db, user.userId, { cityPlaceIds: [...cityNames.keys()], exceptTripId: tripId }),
  );
  const wanted = scope.days.map(
    (d) => `- ${d.day.date}（${cityNames.get(d.segment.cityPlaceId) ?? "城市"}第 ${d.day.dayIndex + 1} 天）[${d.primary.id}]${d.primary.items.length ? `，已排 ${d.primary.items.length} 項` : ""}`,
  );
  const backup = "variantId" in target ? scope.days[0] : null;
  const mainPlan = backup?.day.variants.find((v) => v.isPrimary);
  const request = [
    "目前的行程（方括號內是識別碼）：",
    background,
    "",
    ...(backup
      ? [
          `請為 ${backup.day.date} 排一個備案「${backup.primary.label}」${backup.primary.condition ? `（適用：${backup.primary.condition}）` : ""}，識別碼用 [${backup.primary.id}]。`,
          backup.primary.summary ? `備案的說明：${backup.primary.summary}` : "",
          `這一天的主行程是：${mainPlan?.items.map((i) => i.title).join("、") || "（還沒排）"}。`,
          "備案要能取代主行程，符合適用條件（例如下雨就以室內為主）；同一區域、同樣步調，不要和主行程重複。已確定的安排（航班、住宿、門票）在主行程裡，備案不用再列。",
        ]
      : [`請排這 ${scope.days.length} 天：`, ...wanted]),
    options.priorProposals?.trim()
      ? `\n同一次「一鍵排每日行程」中，前面幾段已經提出、還沒決定的安排（請避免重複類似的景點、餐廳或體驗）：\n${options.priorProposals.trim()}`
      : "",
    visits ? `\n${visits}` : "",
    preferences.trim() ? `\n使用者的偏好：${preferences.trim().slice(0, 1000)}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "daily" };
  const callIds: (string | null)[] = [];
  await chargeAi(db, user.userId, tripId, now());
  let result = await runModel(db, context, () => model.propose({ instructions: DAILY_INSTRUCTIONS, request }));
  callIds.push(result.callId);
  let problems = checkDaily(result.output, scope);
  if (problems.length) {
    await chargeAi(db, user.userId, tripId, now());
    result = await runModel(db, context, () =>
      model.propose({
        instructions: DAILY_INSTRUCTIONS,
        request: `${request}\n\n上一次的安排有這些問題，請修正後重新給一次完整的安排：\n${problems.map((p) => `- ${p}`).join("\n")}`,
      }),
    );
    callIds.push(result.callId);
    problems = checkDaily(result.output, scope);
    if (problems.length) throw new AiUnavailableError(`AI 的安排仍不符合規則（${problems[0]}），請再試一次`);
  }

  const operations = await toOperations(db, deps, user, tripId, scope, result.output, cityNames);
  if (operations.length === 0) throw new AiUnavailableError("AI 認為這幾天不需要調整，請換個說法再試");
  const first = scope.days[0];
  const last = scope.days[scope.days.length - 1];
  const partial = "segmentId" in target && scope.days.length < first.segment.days.length;
  const label =
    "segmentId" in target
      ? partial
        ? `排${cityNames.get(first.segment.cityPlaceId) ?? "這個城市"}的第 ${first.day.dayIndex + 1}–${last.day.dayIndex + 1} 天`
        : `排${cityNames.get(first.segment.cityPlaceId) ?? "這個城市"}的 ${scope.days.length} 天`
      : "variantId" in target
        ? `排 ${first.day.date} 的備案「${first.primary.label}」`
        : `排 ${first.day.date} 這一天`;
  const proposalId = await createProposal(db, actor, tripId, {
    scope: "segmentId" in target ? "segment" : "day",
    prompt: [label, preferences.trim()].filter(Boolean).join("：").slice(0, 1000),
    summary: result.output.summary.trim() || label,
    operations,
  });
  await attachCalls(db, callIds, { proposalId });
  return proposalId;
}
