import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import { transitModes } from "@/db/json-types";

import { AI_MODEL, AiUnavailableError } from "./skeleton-model";

// 建立行程前的 AI 草案：旅遊期間、城市與晚數、每個城市的推薦景點。

const arrival = z
  .object({ mode: z.enum(transitModes), note: z.string().describe("交通方式與大約時間，例如「火車約 3 小時」") })
  .nullable()
  .describe("從上一個城市過來的方式；第一個城市為 null");

/** AI 回傳的格式。 */
export const draftOutputSchema = z.object({
  title: z.string().describe("行程名稱，繁體中文，簡短有味道，例如「葡萄牙慢旅」"),
  summary: z.string().describe("兩三句說明這個草案的想法"),
  period: z.object({
    startDate: z.string().describe("建議出發日，YYYY-MM-DD"),
    nights: z.number().int().describe("總晚數，等於各城市晚數加總"),
    reason: z.string().describe("為什麼建議這段期間（季節、天氣、節慶、人潮），繁體中文"),
  }),
  cities: z
    .array(
      z.object({
        city: z.string().describe("城市名稱，繁體中文（台灣用語）"),
        nights: z.number().int(),
        reason: z.string().describe("為什麼住這裡、住這麼久，含可當日來回的周邊"),
        arrival,
        sights: z
          .array(
            z.object({
              name: z.string().describe("景點、餐廳或體驗的名稱，繁體中文，必要時附當地名稱"),
              why: z.string().describe("一句話說明為什麼推薦"),
            }),
          )
          .describe("這個城市（含當日來回）推薦的地方，6 到 10 個"),
      }),
    )
    .describe("依旅行順序"),
});
export type DraftOutput = z.infer<typeof draftOutputSchema>;

/** 存在資料庫的草案：AI 的內容加上使用者的勾選與自己加的景點。 */
export const draftContentSchema = z.object({
  title: z.string(),
  summary: z.string(),
  period: z.object({ startDate: z.iso.date(), nights: z.number().int().min(1), reason: z.string() }),
  cities: z.array(
    z.object({
      city: z.string().min(1),
      nights: z.number().int().min(1),
      reason: z.string(),
      arrival: z.object({ mode: z.enum(transitModes), note: z.string() }).nullable(),
      sights: z.array(
        z.object({
          name: z.string().min(1),
          why: z.string(),
          selected: z.boolean(),
          addedBy: z.enum(["ai", "user"]),
        }),
      ),
    }),
  ),
});
export type DraftContent = z.infer<typeof draftContentSchema>;

export type DraftRequest = { instructions: string; request: string };

export interface DraftModel {
  propose(input: DraftRequest): Promise<DraftOutput>;
}

export function claudeDraftModel(client = new Anthropic()): DraftModel {
  return {
    async propose({ instructions, request }) {
      try {
        // 草案內容較長，用串流避免逾時，再取完整結果。
        const stream = client.beta.messages.stream({
          model: AI_MODEL,
          max_tokens: 32000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium", format: betaZodOutputFormat(draftOutputSchema) },
          system: [{ type: "text", text: instructions, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: request }],
        });
        const response = await stream.finalMessage();
        if (response.stop_reason === "refusal") throw new AiUnavailableError("AI 這次無法回答，請換個說法再試");
        if (response.stop_reason === "max_tokens") throw new AiUnavailableError("AI 的回答太長被截斷，請縮小範圍再試");
        const text = response.content.find((b) => b.type === "text");
        const parsed = draftOutputSchema.safeParse(text && text.type === "text" ? JSON.parse(text.text) : null);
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
    },
  };
}

export function draftModelFromEnv(): DraftModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeDraftModel() : null;
}
