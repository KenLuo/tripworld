import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { timeSlots } from "@/db/json-types";

import { type AiRequest, type AiResult, searchThenReport } from "./claude";

// 未排入的「貼上連結或文字，由 AI 分析」：AI 讀使用者貼的網頁或文字，整理出名稱、地點、類型、說明，
// 並建議排在哪一天與時段；結果先給使用者確認，按加入才寫入。

export const intakeKinds = ["meal", "sight", "shopping", "activity", "free", "note"] as const;

export const intakeOutputSchema = z.object({
  title: z.string().describe("項目名稱，繁體中文（台灣用語）；連鎖店寫出分店名，例如「南海部品 梅田店」"),
  kind: z.enum(intakeKinds).describe("項目類型：餐廳 meal、景點 sight、購物 shopping、活動 activity、自由活動 free、備註 note"),
  place: z
    .string()
    .nullable()
    .describe("地點：可在地圖上搜尋到的名稱（含城市或地區，例如「佩納宮 辛特拉」）；內容沒有特定地點時為 null"),
  description: z.string().describe("兩三句說明：這是什麼地方、為什麼值得去、要注意什麼（例如公休日、建議停留多久）；不要寫精確營業時間以外的猜測"),
  variantId: z.string().nullable().describe("建議排入哪一天（那一天的方括號識別碼）；找不到合適的日子為 null"),
  slot: z.enum(timeSlots).nullable().describe("建議的時段；不排時為 null"),
  start: z
    .string()
    .nullable()
    .describe("開始時刻 HH:MM（24 小時制）；只有網頁或文字明確寫出這個活動的時刻才填，否則為 null，不要編造"),
  end: z.string().nullable().describe("結束時刻 HH:MM；只有內容明確寫出時才填，否則為 null"),
  reason: z.string().describe("一兩句說明：從內容整理出什麼，以及建議那一天那個時段的理由（和哪些地方順路）"),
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
        toolDescription: "回報整理好的項目（名稱、地點、類型、說明，以及建議的日子與時間）。查完資料後呼叫一次。",
        maxSearches: 3,
        maxFetches: 2,
        maxTokens: 16000,
      }),
  };
}

export function intakeModelFromEnv(): IntakeModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeIntakeModel() : null;
}
