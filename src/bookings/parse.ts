import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { type AiContent, type AiResult, AiUnavailableError, structuredCall } from "@/ai/claude";
import { chargeAi } from "@/ai/quota";
import { runModel } from "@/ai/usage";
import { type Actor, assertCanOnTrip, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { TripRuleError } from "@/trip/core";

import { type Arrangement, arrangementKinds, arrangementSchema, cleanArrangement } from "./arrangement";

// 解析確認信：一次一份（PDF、截圖或貼上的文字），由 AI 整理成已確定的安排，
// 存成「待核對」，使用者核對後才用於規劃。原始檔不保存：只在這次請求中送給 AI，解析完即丟棄。
// 每份計一次每日 AI 次數。

/** 一份檔案的大小上限（Vercel 函式的請求上限約 4.5 MB）。 */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** 貼上文字的長度上限。 */
export const MAX_TEXT_CHARS = 30_000;
/** 一次最多選幾份（畫面限制；伺服器端每次只收一份）。 */
export const MAX_FILES_PER_IMPORT = 5;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export type ImportSource =
  | { type: "pdf"; data: string }
  | { type: "image"; mediaType: ImageType; data: string }
  | { type: "text"; text: string };

export const PARSE_INSTRUCTIONS = `你是旅行訂位資料的整理員。使用者會給你一份訂位確認信、電子機票、訂房確認、門票或車票（PDF、截圖或文字），請整理出其中「已確定」的安排。

規則：
- 只整理文件裡明確寫出的內容，不要推測或補上文件沒有的日期、時刻、地點。缺少日期的項目不要列出。
- 日期用 YYYY-MM-DD，時間用 24 小時制 HH:MM，一律是文件上的當地時間，不要換算時區。
- 機票：每一段航班各列一筆（轉機的每一段、去程與回程都分開）。title 用「航空公司代碼與班次 出發城市 → 抵達城市」，例如「TK 25 台北 → 伊斯坦堡」；from、to 寫機場名稱與三碼代號，例如「桃園 TPE」；startDate/startTime 是起飛，endDate/endTime 是抵達。
- 住宿：title 用飯店名稱（保留原文）；startDate 是入住日、endDate 是退房日；startTime、endTime 是入住與退房時間（有寫才填）；city 是所在城市（繁體中文）；address 有寫就填。
- 門票（景點、表演、導覽、餐廳訂位）：title 用活動或場館名稱；startDate/startTime 是使用的日期時間；city 是所在城市。
- 交通票（火車、巴士、船、包車）：title 用「營運者與車次 出發 → 抵達」；from、to 寫車站；startDate/startTime 出發，endDate/endTime 抵達。
- 機場接送（送機、接機）也算交通票：title 用「送機 上車地點 → 機場」或「接機 機場 → 下車地點」；from、to 寫上下車地點（飯店名稱或機場）；startDate/startTime 是約定的上車日期與時間；司機聯絡方式、等候規則寫在 note。
- confirmationCode 是訂位代號；costAmount 與 costCurrency 是總金額與三碼幣別（有寫才填，金額只寫數字）。
- note 寫使用者需要注意的事，例如行李額度、取票方式、取消期限、入住須知，一兩句繁體中文。
- 沒有的欄位填 null。文件不是訂位資料時，arrangements 為空陣列，並在 message 說明。
- message 用一句繁體中文說明整理了什麼，或有什麼看不清楚、需要使用者核對的地方。`;

const nullable = <T extends z.ZodType>(schema: T) => schema.nullable();

export const parseOutputSchema = z.object({
  arrangements: z.array(
    z.object({
      kind: z.enum(arrangementKinds),
      title: z.string(),
      startDate: z.string().describe("YYYY-MM-DD"),
      startTime: nullable(z.string().describe("HH:MM")),
      endDate: nullable(z.string().describe("YYYY-MM-DD")),
      endTime: nullable(z.string().describe("HH:MM")),
      from: nullable(z.string()),
      to: nullable(z.string()),
      city: nullable(z.string()),
      address: nullable(z.string()),
      carrier: nullable(z.string().describe("航空公司或營運者")),
      number: nullable(z.string().describe("班次或車次")),
      confirmationCode: nullable(z.string()),
      costAmount: nullable(z.string().describe("只含數字與小數點")),
      costCurrency: nullable(z.string().describe("三碼幣別，例如 EUR")),
      note: nullable(z.string()),
    }),
  ),
  message: z.string(),
});
export type ParseOutput = z.infer<typeof parseOutputSchema>;

export interface ParseModel {
  extract(input: { instructions: string; content: AiContent }): Promise<AiResult<ParseOutput>>;
}

export function claudeParseModel(client = new Anthropic()): ParseModel {
  return {
    extract: (input) =>
      structuredCall(client, parseOutputSchema, { instructions: input.instructions, request: "", content: input.content, maxTokens: 8000 }),
  };
}

export function parseModelFromEnv(): ParseModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeParseModel() : null;
}

function contentOf(source: ImportSource): AiContent {
  const ask = { type: "text" as const, text: "請整理這份文件裡已確定的安排。" };
  switch (source.type) {
    case "pdf":
      return [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: source.data } }, ask];
    case "image":
      return [{ type: "image", source: { type: "base64", media_type: source.mediaType, data: source.data } }, ask];
    case "text":
      return [{ type: "text", text: `以下是確認信的內容：\n\n${source.text}` }, ask];
  }
}

/** 檢查來源的格式與大小（不合就丟出可顯示的錯誤）。 */
export function checkSource(source: ImportSource) {
  if (source.type === "text") {
    if (!source.text.trim()) throw new TripRuleError("請貼上確認信的內容");
    if (source.text.length > MAX_TEXT_CHARS) throw new TripRuleError(`文字太長（上限 ${MAX_TEXT_CHARS.toLocaleString()} 字），請只貼訂位的部分`);
    return;
  }
  // base64 每 4 個字元代表 3 個位元組。
  if ((source.data.length * 3) / 4 > MAX_FILE_BYTES) throw new TripRuleError("檔案太大（上限 4 MB），請改用截圖或只匯出訂位那一頁");
}

/** AI 的結果轉成安排；不合格式的略過並計數。 */
export function toArrangements(output: ParseOutput) {
  const valid: Arrangement[] = [];
  let skipped = 0;
  for (const raw of output.arrangements) {
    const cleaned = cleanArrangement({
      ...raw,
      title: raw.title.trim(),
      costAmount: raw.costAmount?.replace(/[^\d.]/g, "") || null,
      costCurrency: raw.costCurrency?.trim().toUpperCase() || null,
    });
    // 只有金額或只有幣別時兩者都不留，免得整筆被擋下。
    if (!cleaned.costAmount || !cleaned.costCurrency) {
      delete cleaned.costAmount;
      delete cleaned.costCurrency;
    }
    const parsed = arrangementSchema.safeParse(cleaned);
    if (parsed.success) valid.push(parsed.data);
    else skipped += 1;
  }
  return { arrangements: valid, skipped };
}

export type ImportTarget = { kind: "draft"; draftId: string; ownerId: string } | { kind: "trip"; tripId: string };

/**
 * 解析一份確認信。草案：呼叫端已確認是自己的草案（ownerId）；行程：要有使用 AI 的權限。
 * 回傳整理出的安排（尚未寫入，由呼叫端存成待核對）與 AI 的說明。
 */
export async function parseConfirmation(
  db: Db,
  deps: { model: ParseModel | null; now?: () => Date },
  actor: Actor,
  target: ImportTarget,
  source: ImportSource,
) {
  if (actor.kind !== "user") throw new PermissionError("請先登入");
  if (target.kind === "trip") await assertCanOnTrip(db, actor, target.tripId, "trip.useAi");
  else if (target.ownerId !== actor.userId) throw new PermissionError("找不到這份草案");
  checkSource(source);
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const tripId = target.kind === "trip" ? target.tripId : null;
  await chargeAi(db, actor.userId, tripId, (deps.now ?? (() => new Date()))());
  const { output } = await runModel(
    db,
    { userId: actor.userId, tripId, draftId: target.kind === "draft" ? target.draftId : null, feature: "import" },
    () => model.extract({ instructions: PARSE_INSTRUCTIONS, content: contentOf(source) }),
  );
  const { arrangements, skipped } = toArrangements(output);
  return { arrangements, skipped, message: output.message.trim() };
}
