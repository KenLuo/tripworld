import { eq } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import type { ItemTime } from "@/db/json-types";
import { places } from "@/db/schema";
import { isShortMapsLink, parsePlaceInput } from "@/places/links";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { ProposalError } from "@/proposals/engine";

import { describeTripForAi } from "./context";
import type { IntakeModel, IntakeOutput } from "./intake-model";
import { assertSearchQuota, chargeAi } from "./quota";
import { type CallContext, runModel } from "./usage";

// 未排入的「貼上連結或文字，由 AI 分析」：
// 1. 使用者貼任何連結（景點官網、文章、Google 地圖）或一段文字。
// 2. AI 讀網頁或文字（可網路搜尋），整理名稱、地點、類型、說明，並以整趟行程為背景建議最順路的日子與時段；
//    內容明確寫出時刻才給鐘點。Google 地圖連結先經地點服務查詢，座標交給 AI 認明是哪一家。
// 3. 這一步不寫入任何資料；結果回到畫面給使用者確認、修改，按加入才由使用者自己寫入（與手動新增相同）。

export const INTAKE_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，正在幫一個喜歡慢步調、深度旅行的台灣家庭，把使用者想去的一個地方整理成行程項目。

使用者給的可能是任何網頁連結（景點官網、部落格文章、活動頁面、訂位頁面）、Google 地圖的分享連結，或一段文字。
- 是網頁連結時，先用 web_fetch 讀取那一頁，以頁面內容為準；讀不到再用網路搜尋。
- 是 Google 地圖連結且附有「指定位置」座標時，那就是使用者在地圖上點的那一家（連鎖店請認明是這一家分店），一律以這個座標為準，不要換成同名的其他分店。
- 是一段文字時，從文字中找出要去的地方與時間。

規則：
- 用網路搜尋確認這個地點是什麼、在哪一區、適合怎麼去；查不到的不要編造。
- title 用繁體中文（台灣用語）寫，連鎖店寫出分店名；kind 依地點性質選。
- place 寫可以在地圖上搜尋到的名稱（原文或英文名稱加城市），內容沒有特定地點時為 null。
- description 兩三句，寫給同行家人看：這是什麼地方、為什麼值得去、要注意什麼。不要寫出座標數字。
- 從行程中挑最順路的一天建議排入（和同一天其他地點在同一區或沿線），variantId 用那一天的方括號識別碼，slot 選時段（上午、中午、下午、傍晚、晚上、全天，餐廳可用早餐、午餐、晚餐）。避開已排滿的時段，不要排在抵達或離開的移動日，除非就在機場或車站附近。內容寫明日期時，排在那一天。找不到合適的日子時 variantId 與 slot 為 null。
- start、end 只有在網頁或文字明確寫出這個活動的時刻（例如表演 19:30 開演）才填，否則一律為 null。不要編造精確時刻。`;

export type IntakeDeps = { model: IntakeModel | null; places: PlacesProvider | null; now?: () => Date };

/** AI 整理的結果，給使用者確認後再加入。 */
export type IntakeDraft = {
  title: string;
  kind: IntakeOutput["kind"];
  /** 地點：名稱或 Google 地圖連結，加入時經地點服務查詢。 */
  place: string;
  description: string;
  /** 建議排入的那一天（主版本識別碼）；null 為未排入。 */
  variantId: string | null;
  time: ItemTime | null;
  reason: string;
  /** 沒有 AI 服務等情況的提示。 */
  notice?: string;
};

type User = Extract<Actor, { kind: "user" }>;

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const isMapsLink = (input: string) => isShortMapsLink(input) || parsePlaceInput(input).type === "link";
const isLink = (input: string) => /^https?:\/\//i.test(input);

/** 把 AI 的回答整理成草稿：建議的日子不在行程中就不排；時刻格式不對就退回時段。 */
export function checkIntake(output: IntakeOutput, variantIds: ReadonlySet<string>, input: string): Omit<IntakeDraft, "notice"> {
  const variantId = output.variantId && variantIds.has(output.variantId) ? output.variantId : null;
  const start = output.start?.trim() ?? "";
  const end = output.end?.trim() ?? "";
  let time: ItemTime | null = null;
  if (CLOCK.test(start)) time = CLOCK.test(end) && end > start ? { type: "clock", start, end } : { type: "clock", start };
  else if (variantId && output.slot) time = { type: "slot", slot: output.slot };

  const mapsLink = isMapsLink(input);
  // 一般網頁的連結留在說明裡，之後還找得到原文。
  const source = isLink(input) && !mapsLink ? `\n來源：${input.slice(0, 500)}` : "";
  return {
    title: output.title.trim().slice(0, 120) || "想去的地方",
    kind: output.kind,
    place: mapsLink ? input : (output.place?.trim().slice(0, 200) ?? ""),
    description: `${output.description.trim()}${source}`.slice(0, 2000),
    variantId,
    time,
    reason: output.reason.trim().slice(0, 500),
  };
}

/** 沒有 AI 服務時的草稿：把使用者輸入的內容放進對應欄位，請使用者自己填寫。 */
export function fallbackDraft(input: string): IntakeDraft {
  const mapsLink = isMapsLink(input);
  const link = isLink(input);
  const mapsName = mapsLink ? parsePlaceInput(input) : null;
  return {
    title: link ? (mapsName?.type === "link" ? (mapsName.name ?? "") : "") : input.slice(0, 120),
    kind: "sight",
    place: link && !mapsLink ? "" : input.slice(0, 500),
    description: link && !mapsLink ? `來源：${input.slice(0, 500)}` : "",
    variantId: null,
    time: null,
    reason: "",
    notice: "尚未設定 AI 服務，請自己填寫名稱與說明後加入",
  };
}

/** 請 AI 分析使用者貼的連結或文字，回傳草稿；不寫入行程。 */
export async function analyzePlaceInput(db: Db, deps: IntakeDeps, actor: Actor, tripId: string, rawInput: string): Promise<IntakeDraft> {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  const user = actor as User;
  const input = rawInput.trim().slice(0, 2000);
  if (!input) throw new ProposalError("請貼上連結或輸入文字");
  const model = deps.model;
  if (!model) return fallbackDraft(input);
  const now = deps.now ?? (() => new Date());

  // Google 地圖連結：先查出是哪一家，座標交給 AI。
  let mapName: string | null = null;
  let location: { lat: number; lng: number } | null = null;
  let notice: string | undefined;
  if (isMapsLink(input)) {
    const place = await resolvePlace(db, { provider: deps.places }, { input, kind: "sight", tripId, userId: user.userId });
    const [row] = await db.select({ name: places.name }).from(places).where(eq(places.id, place.placeId));
    mapName = row?.name ?? null;
    location = place.location ?? null;
    notice = place.notice;
  }

  const { text: background, view } = await describeTripForAi(db, tripId, { withIds: true });
  const kindOfInput = isMapsLink(input) ? "Google 地圖連結" : isLink(input) ? "網頁連結" : "文字";
  const request = [
    "目前的行程（方括號內是識別碼）：",
    background,
    "",
    `使用者貼上的${kindOfInput}：`,
    input,
    mapName ? `地圖上的名稱：${mapName}` : "",
    location ? `指定位置：${location.lat.toFixed(5)},${location.lng.toFixed(5)}` : "",
    "請整理成一個項目，並建議最順路的一天與時段。",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "intake" };
  await assertSearchQuota(db, tripId);
  await chargeAi(db, user.userId, tripId, now());
  const result = await runModel(db, context, () => model.fill({ instructions: INTAKE_INSTRUCTIONS, request }));

  // 只接受主版本（畫面的「排在哪一天」選單只列主版本）。
  const variantIds = new Set(view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.filter((v) => v.isPrimary).map((v) => v.id))));
  const draft = checkIntake(result.output, variantIds, input);
  if (!result.output.title.trim() && mapName) draft.title = mapName;
  return { ...draft, ...(notice ? { notice } : {}) };
}
