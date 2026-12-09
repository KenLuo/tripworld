import { eq } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { acceptProposal, type AcceptOutcome, createProposal, ProposalError } from "@/proposals/engine";
import type { Operation } from "@/proposals/operations";

import { describeTripForAi } from "./context";
import type { IntakeModel, IntakeOutput } from "./intake-model";
import { assertSearchQuota, chargeAi } from "./quota";
import { AiUnavailableError } from "./skeleton-model";
import { attachCalls, type CallContext, runModel } from "./usage";

// 未排入的「貼上地圖連結，由 AI 填寫」：
// 1. 地點經地點服務查詢（連結帶座標時只找那一家附近），只存識別碼。
// 2. AI 以網路搜尋查這個地點，寫名稱、類型、說明；要排入時以整趟行程為背景挑最順路的日子與時段。
// 3. 結果是一份只新增這一項的提案；這是使用者按下的動作，建立後直接採用（仍可整批還原）。

export const INTAKE_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，正在幫一個喜歡慢步調、深度旅行的台灣家庭，把使用者想去的一個地方整理成行程項目。

使用者給的是 Google 地圖的分享連結或地點名稱。若附有「指定位置」座標，那就是使用者在地圖上點的那一家（連鎖店請認明是這一家分店），查資料與判斷區域時一律以這個座標為準，不要換成同名的其他分店。

規則：
- 用網路搜尋確認這個地點是什麼、在哪一區、適合怎麼去；查不到的不要編造。
- title 用繁體中文（台灣用語）寫，連鎖店寫出分店名；kind 依地點性質選。
- description 兩三句，寫給同行家人看：這是什麼地方、為什麼值得去、要注意什麼。不要寫出座標數字。
- 使用者要求排入時：從行程中挑最順路的一天（和同一天其他地點在同一區或沿線），variantId 用那一天的方括號識別碼，slot 選時段（上午、中午、下午、傍晚、晚上、全天，餐廳可用早餐、午餐、晚餐）。避開已排滿的時段，不要排在抵達或離開的移動日，除非就在機場或車站附近。
- 使用者沒有要求排入時，variantId 與 slot 一律為 null。
- 不要編造精確時刻。`;

export type IntakeDeps = { model: IntakeModel | null; places: PlacesProvider | null; now?: () => Date };

type User = Extract<Actor, { kind: "user" }>;

/** 檢查 AI 指定的日子是否存在；不存在就退回未排入。 */
export function checkIntake(output: IntakeOutput, variantIds: ReadonlySet<string>, schedule: boolean) {
  const variantId = schedule && output.variantId && variantIds.has(output.variantId) ? output.variantId : null;
  return { variantId, slot: variantId ? output.slot : null };
}

export async function requestPlaceIntake(
  db: Db,
  deps: IntakeDeps,
  actor: Actor,
  tripId: string,
  rawInput: string,
  options: { schedule: boolean },
): Promise<{ outcome: AcceptOutcome; title: string; scheduled: boolean; reason: string; notice?: string }> {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  const user = actor as User;
  const input = rawInput.trim().slice(0, 2000);
  if (!input) throw new ProposalError("請貼上地圖連結或輸入地點名稱");
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  const place = await resolvePlace(db, { provider: deps.places }, { input, kind: "sight", tripId, userId: user.userId });
  const [row] = await db.select({ name: places.name }).from(places).where(eq(places.id, place.placeId));
  const isLink = /^https?:\/\//i.test(input);

  const { text: background, view } = await describeTripForAi(db, tripId, { withIds: options.schedule });
  const request = [
    options.schedule ? "目前的行程（方括號內是識別碼）：" : "行程背景：",
    background,
    "",
    isLink ? `使用者貼上的地圖連結：${input}` : `使用者輸入的地點：${input}`,
    row?.name ? `地圖上的名稱：${row.name}` : "",
    place.location ? `指定位置：${place.location.lat.toFixed(5)},${place.location.lng.toFixed(5)}` : "",
    options.schedule ? "請整理這個地點，並排入最順路的一天與時段。" : "請整理這個地點，先放進未排入（不要排入任何一天）。",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "intake" };
  await assertSearchQuota(db, tripId);
  await chargeAi(db, user.userId, tripId, now());
  const result = await runModel(db, context, () => model.fill({ instructions: INTAKE_INSTRUCTIONS, request }));
  const output = result.output;
  const title = output.title.trim().slice(0, 120) || row?.name || "想去的地方";

  const variantIds = new Set(view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.map((v) => v.id))));
  const target = checkIntake(output, variantIds, options.schedule);
  // 沒有地圖服務時地點只有名稱，把使用者的連結留在說明裡，之後還找得到。
  const link = isLink && !place.verified ? `\n地圖連結：${input.slice(0, 500)}` : "";
  const description = `${output.description.trim()}${link}`.slice(0, 2000) || undefined;
  const reason = output.reason.trim().slice(0, 500);
  const operations: Operation[] = [
    {
      op: "add_item",
      variantId: target.variantId,
      item: {
        kind: output.kind,
        title,
        placeId: place.placeId,
        ...(description ? { description } : {}),
        ...(target.slot ? { time: { type: "slot" as const, slot: target.slot } } : {}),
      },
    },
  ];
  const proposalId = await createProposal(db, actor, tripId, {
    scope: "item",
    prompt: `${options.schedule ? "加入並排入最佳時間" : "加入未排入"}：${input.slice(0, 200)}`,
    summary: reason || `加入「${title}」`,
    operations,
  });
  await attachCalls(db, [result.callId], { proposalId });
  const outcome = await acceptProposal(db, actor, proposalId, [0]);
  return {
    outcome,
    title,
    scheduled: target.variantId !== null,
    reason,
    ...(place.notice ? { notice: place.notice } : {}),
  };
}
