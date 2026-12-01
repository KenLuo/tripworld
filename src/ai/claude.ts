import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

import { AI_MODEL, AiUnavailableError } from "./skeleton-model";

// 以固定格式呼叫 Claude：用串流避免長回答逾時，回傳經 zod 驗證的結果。
// 拒答、截斷、格式錯誤與服務錯誤一律轉成可顯示的 AiUnavailableError。
export async function structuredCall<T extends z.ZodType>(
  client: Anthropic,
  schema: T,
  input: { instructions: string; request: string; maxTokens?: number },
): Promise<z.infer<T>> {
  try {
    const stream = client.beta.messages.stream({
      model: AI_MODEL,
      max_tokens: input.maxTokens ?? 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
      system: [{ type: "text", text: input.instructions, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: input.request }],
    });
    const response = await stream.finalMessage();
    if (response.stop_reason === "refusal") throw new AiUnavailableError("AI 這次無法回答，請換個說法再試");
    if (response.stop_reason === "max_tokens") throw new AiUnavailableError("AI 的回答太長被截斷，請縮小範圍再試");
    const text = response.content.find((b) => b.type === "text");
    const parsed = schema.safeParse(text && text.type === "text" ? JSON.parse(text.text) : null);
    if (!parsed.success) throw new AiUnavailableError("AI 的回答格式不正確，請再試一次");
    return parsed.data;
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    if (error instanceof SyntaxError) throw new AiUnavailableError("AI 的回答格式不正確，請再試一次");
    if (error instanceof Anthropic.RateLimitError) throw new AiUnavailableError("AI 服務忙碌中，請稍後再試");
    if (error instanceof Anthropic.AuthenticationError) throw new AiUnavailableError("AI 服務的金鑰無效，請聯絡管理者");
    if (error instanceof Anthropic.APIError) throw new AiUnavailableError("AI 服務暫時無法使用，請稍後再試");
    throw error;
  }
}
