import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { toJSONSchema, type z } from "zod";

import type { AiUsage } from "./pricing";

export const AI_MODEL = "claude-opus-5-5";

/** 可以直接顯示給使用者的 AI 錯誤；已經產生費用時附上用量，讓呼叫端照樣記帳。 */
export class AiUnavailableError extends Error {
  constructor(
    message: string,
    public readonly usage: AiUsage | null = null,
  ) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

/** 模型回傳的結果與這次呼叫的用量（替身模型可以不給用量）。 */
export type AiResult<T> = { output: T; usage: AiUsage | null };

export type AiRequest = { instructions: string; request: string };

/** 使用者訊息可以是文字，或附上檔案（PDF、圖片）的內容區塊。 */
export type AiContent = string | Anthropic.Beta.BetaContentBlockParam[];

export function usageOf(response: Anthropic.Beta.BetaMessage): AiUsage {
  return {
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    webSearches: response.usage.server_tool_use?.web_search_requests ?? 0,
  };
}

// 以固定格式呼叫 Claude：用串流避免長回答逾時，回傳經 zod 驗證的結果與用量。
// 拒答、截斷、格式錯誤與服務錯誤一律轉成可顯示的 AiUnavailableError。
export async function structuredCall<T extends z.ZodType>(
  client: Anthropic,
  schema: T,
  input: AiRequest & { maxTokens?: number; model?: string; effort?: "low" | "medium" | "high"; content?: AiContent },
): Promise<AiResult<z.infer<T>>> {
  try {
    const stream = client.beta.messages.stream({
      model: input.model ?? AI_MODEL,
      max_tokens: input.maxTokens ?? 32000,
      // 遇到安全分類拒絕時，由伺服器自動改用合適的模型重試。
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: input.effort ?? "medium", format: betaZodOutputFormat(schema) },
      system: [{ type: "text", text: input.instructions, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: input.content ?? input.request }],
    });
    const response = await stream.finalMessage();
    const usage = usageOf(response);
    if (response.stop_reason === "refusal") throw new AiUnavailableError("AI 這次無法回答，請換個說法再試", usage);
    if (response.stop_reason === "max_tokens") throw new AiUnavailableError("AI 的回答太長被截斷，請縮小範圍再試", usage);
    const text = response.content.find((b) => b.type === "text");
    let json: unknown = null;
    try {
      json = text && text.type === "text" ? JSON.parse(text.text) : null;
    } catch {
      throw new AiUnavailableError("AI 的回答格式不正確，請再試一次", usage);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new AiUnavailableError("AI 的回答格式不正確，請再試一次", usage);
    return { output: parsed.data, usage };
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    if (error instanceof Anthropic.RateLimitError) throw new AiUnavailableError("AI 服務忙碌中，請稍後再試");
    if (error instanceof Anthropic.AuthenticationError) throw new AiUnavailableError("AI 服務的金鑰無效，請聯絡管理者");
    if (error instanceof Anthropic.APIError) throw new AiUnavailableError("AI 服務暫時無法使用，請稍後再試");
    throw error;
  }
}

/** 把 zod 格式轉成嚴格的 JSON Schema（工具輸入用）：不帶 $schema，所有物件都不允許額外欄位。 */
function strictJsonSchema(schema: z.ZodType) {
  // 嚴格模式不支援數值與長度限制；拿掉後由 zod 在取回時驗證。
  const UNSUPPORTED = new Set(["$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems", "pattern"]);
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== "object") return node;
    return Object.fromEntries(Object.entries(node).filter(([key]) => !UNSUPPORTED.has(key)).map(([key, value]) => [key, clean(value)]));
  };
  return clean(toJSONSchema(schema)) as Anthropic.Beta.BetaTool.InputSchema;
}

const addUsage = (a: AiUsage | null, b: AiUsage): AiUsage =>
  a
    ? {
        model: b.model,
        inputTokens: a.inputTokens + b.inputTokens,
        outputTokens: a.outputTokens + b.outputTokens,
        cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
        cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
        webSearches: (a.webSearches ?? 0) + (b.webSearches ?? 0),
      }
    : b;

/**
 * 先用網路搜尋查資料，再以固定格式的工具回報結果（門票、開放時間等需要最新資料時使用）。
 * 搜尋由 Anthropic 伺服器執行；結果以工具輸入的形式取回並經 zod 驗證，不另外回傳工具結果。
 * 搜尋次數上限 maxSearches；伺服器暫停（pause_turn）時接著送回去讓它繼續。
 */
export async function searchThenReport<T extends z.ZodType>(
  client: Anthropic,
  schema: T,
  input: AiRequest & { toolName: string; toolDescription: string; maxSearches: number; maxFetches?: number; maxTokens?: number },
): Promise<AiResult<z.infer<T>>> {
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    { type: "web_search_20260209", name: "web_search", max_uses: input.maxSearches },
    // 讀取使用者貼上的網頁（呼叫端要求時才提供）。
    ...(input.maxFetches
      ? [{ type: "web_fetch_20260209" as const, name: "web_fetch" as const, max_uses: input.maxFetches, max_content_tokens: 20000 }]
      : []),
    { name: input.toolName, description: input.toolDescription, strict: true, input_schema: strictJsonSchema(schema) },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: input.request }];
  let usage: AiUsage | null = null;
  let reminded = false;
  try {
    for (let round = 0; round < 6; round++) {
      const stream = client.beta.messages.stream({
        model: AI_MODEL,
        max_tokens: input.maxTokens ?? 32000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: [{ type: "text", text: input.instructions, cache_control: { type: "ephemeral" } }],
        tools,
        messages,
      });
      const response = await stream.finalMessage();
      usage = addUsage(usage, usageOf(response));
      if (response.stop_reason === "refusal") throw new AiUnavailableError("AI 這次無法回答，請換個說法再試", usage);
      if (response.stop_reason === "max_tokens") throw new AiUnavailableError("AI 的回答太長被截斷，請縮小範圍再試", usage);
      const report = response.content.find((b) => b.type === "tool_use" && b.name === input.toolName);
      if (report && report.type === "tool_use") {
        const parsed = schema.safeParse(report.input);
        if (!parsed.success) throw new AiUnavailableError("AI 的回答格式不正確，請再試一次", usage);
        return { output: parsed.data, usage };
      }
      messages.push({ role: "assistant", content: response.content });
      if (response.stop_reason === "pause_turn") continue;
      // 查完資料卻沒有回報：提醒一次用工具回報。
      if (reminded) break;
      reminded = true;
      messages.push({ role: "user", content: `請用 ${input.toolName} 工具回報結果。` });
    }
    throw new AiUnavailableError("AI 沒有回報結果，請再試一次", usage);
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    if (error instanceof Anthropic.RateLimitError) throw new AiUnavailableError("AI 服務忙碌中，請稍後再試", usage);
    if (error instanceof Anthropic.AuthenticationError) throw new AiUnavailableError("AI 服務的金鑰無效，請聯絡管理者", usage);
    if (error instanceof Anthropic.APIError) throw new AiUnavailableError("AI 服務暫時無法使用，請稍後再試", usage);
    throw error;
  }
}
