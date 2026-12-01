import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import { transitModes } from "@/db/json-types";

// 骨架提案的 AI 呼叫（T13）。這個檔案只負責「問 AI、拿回結構化結果」；
// 檢查、地點對應、轉成提案都在 skeleton.ts，測試時以替身取代本檔的實作。

export const AI_MODEL = "claude-opus-5-5";

/** AI 必須回傳的格式。數值範圍等限制由 skeleton.ts 在程式裡檢查。 */
export const skeletonOutputSchema = z.object({
  summary: z.string().describe("一句話說明這個分配的想法，繁體中文"),
  segments: z
    .array(
      z.object({
        city: z.string().describe("城市名稱，繁體中文（台灣用語），例如 里斯本、波多"),
        nights: z.number().int().describe("住幾晚"),
        suggestedNightsMin: z.number().int().describe("建議晚數的下限"),
        suggestedNightsMax: z.number().int().describe("建議晚數的上限"),
        reason: z.string().describe("為什麼這樣安排，包含可當日來回的周邊，繁體中文，兩三句"),
        arrival: z
          .object({
            mode: z.enum(transitModes),
            note: z.string().describe("從上一個城市怎麼來、大約多久，例如「火車約 3 小時」；不要寫精確班次時間"),
          })
          .nullable()
          .describe("從上一個城市段過來的方式；第一個城市為 null"),
      }),
    )
    .describe("依旅行順序排列的城市段"),
});

export type SkeletonOutput = z.infer<typeof skeletonOutputSchema>;

export type SkeletonRequest = {
  /** 固定不變的規則（放在 system，利於快取）。 */
  instructions: string;
  /** 這一次的行程資料與需求。 */
  request: string;
};

export interface SkeletonModel {
  propose(input: SkeletonRequest): Promise<SkeletonOutput>;
}

export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

export function claudeSkeletonModel(client = new Anthropic()): SkeletonModel {
  return {
    async propose({ instructions, request }) {
      try {
        const response = await client.beta.messages.parse({
          model: AI_MODEL,
          max_tokens: 16000,
          // 遇到安全分類拒絕時，由伺服器自動改用合適的模型重試。
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium", format: betaZodOutputFormat(skeletonOutputSchema) },
          system: [{ type: "text", text: instructions, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: request }],
        });
        if (response.stop_reason === "refusal") throw new AiUnavailableError("AI 這次無法回答，請換個說法再試");
        if (response.stop_reason === "max_tokens") throw new AiUnavailableError("AI 的回答太長被截斷，請減少城市數再試");
        if (!response.parsed_output) throw new AiUnavailableError("AI 的回答格式不正確，請再試一次");
        return response.parsed_output;
      } catch (error) {
        if (error instanceof AiUnavailableError) throw error;
        if (error instanceof Anthropic.RateLimitError) throw new AiUnavailableError("AI 服務忙碌中，請稍後再試");
        if (error instanceof Anthropic.AuthenticationError) throw new AiUnavailableError("AI 服務的金鑰無效，請聯絡管理者");
        if (error instanceof Anthropic.APIError) throw new AiUnavailableError("AI 服務暫時無法使用，請稍後再試");
        throw error;
      }
    },
  };
}

/** 依環境變數建立；沒有金鑰時回傳 null。 */
export function skeletonModelFromEnv(): SkeletonModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeSkeletonModel() : null;
}
