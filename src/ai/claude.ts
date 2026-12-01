import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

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

export function usageOf(response: Anthropic.Beta.BetaMessage): AiUsage {
  return {
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
  };
}

// 以固定格式呼叫 Claude：用串流避免長回答逾時，回傳經 zod 驗證的結果與用量。
// 拒答、截斷、格式錯誤與服務錯誤一律轉成可顯示的 AiUnavailableError。
export async function structuredCall<T extends z.ZodType>(
  client: Anthropic,
  schema: T,
  input: AiRequest & { maxTokens?: number },
): Promise<AiResult<z.infer<T>>> {
  try {
    const stream = client.beta.messages.stream({
      model: AI_MODEL,
      max_tokens: input.maxTokens ?? 32000,
      // 遇到安全分類拒絕時，由伺服器自動改用合適的模型重試。
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
      system: [{ type: "text", text: input.instructions, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: input.request }],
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
