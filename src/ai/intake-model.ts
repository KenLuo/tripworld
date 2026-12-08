import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { timeSlots } from "@/db/json-types";

import { type AiRequest, type AiResult, searchThenReport } from "./claude";

// 未排入的「貼上地圖連結，由 AI 填寫」：AI 查這個地點的資料，寫好名稱、類型與說明；
// 使用者要求「排入最佳時間」時，再挑最順路的那一天與時段。

export const intakeKinds = ["meal", "sight", "shopping", "activity", "free", "note"] as const;

export const intakeOutputSchema = z.object({
  title: z.string().describe("項目名稱，繁體中文（台灣用語）；連鎖店寫出分店名，例如「南海部品 梅田店」"),
  kind: z.enum(intakeKinds).describe("項目類型：餐廳 meal、景點 sight、購物 shopping、活動 activity、自由活動 free、備註 note"),
  description: z.string().describe("兩三句說明：這是什麼地方、為什麼值得去、要注意什麼（例如公休日、建議停留多久）；不要寫精確營業時間以外的猜測"),
  variantId: z.string().nullable().describe("排入哪一天（那一天的方括號識別碼）；不排或找不到合適的日子為 null"),
  slot: z.enum(timeSlots).nullable().describe("排入的時段；不排時為 null。不要給精確時刻"),
  reason: z.string().describe("一兩句說明：排在那一天那個時段的理由（和哪些地方順路）；不排時說明整理了什麼"),
});
export type IntakeOutput = z.infer<typeof intakeOutputSchema>;

export interface IntakeModel {
  fill(input: AiRequest): Promise<AiResult<IntakeOutput>>;
}

export function claudeIntakeModel(client = new Anthropic()): IntakeModel {
  return {
    fill: (input) =>
      searchThenReport(client, intakeOutputSchema, {
        ...input,
        toolName: "save_place_item",
        toolDescription: "回報整理好的項目（名稱、類型、說明，以及要排入的日子與時段）。查完資料後呼叫一次。",
        maxSearches: 3,
        maxTokens: 16000,
      }),
  };
}

export function intakeModelFromEnv(): IntakeModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeIntakeModel() : null;
}
