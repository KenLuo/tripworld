import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { transitModes } from "@/db/json-types";

import { AI_MODEL, type AiResult, AiUnavailableError, structuredCall } from "./claude";

// 骨架提案的 AI 呼叫（T13）。這個檔案只負責「問 AI、拿回結構化結果」；
// 檢查、地點對應、轉成提案都在 skeleton.ts，測試時以替身取代本檔的實作。

export { AI_MODEL, AiUnavailableError };

/** AI 必須回傳的格式。數值範圍等限制由 skeleton.ts 在程式裡檢查。 */
export const skeletonOutputSchema = z.object({
  summary: z.string().describe("一句話說明這個分配的想法，繁體中文"),
  segments: z
    .array(
      z.object({
        city: z.string().describe("城市名稱，繁體中文（台灣用語），例如 里斯本、波多"),
        localName: z.string().describe("城市的當地文字名稱，例如 Lisboa、Αθήνα、広島"),
        englishName: z.string().describe("城市的英文名稱，例如 Lisbon、Athens、Hiroshima"),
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
  propose(input: SkeletonRequest): Promise<AiResult<SkeletonOutput>>;
}

export function claudeSkeletonModel(client = new Anthropic()): SkeletonModel {
  return { propose: (input) => structuredCall(client, skeletonOutputSchema, { ...input, maxTokens: 16000 }) };
}

/** 依環境變數建立；沒有金鑰時回傳 null。 */
export function skeletonModelFromEnv(): SkeletonModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeSkeletonModel() : null;
}
