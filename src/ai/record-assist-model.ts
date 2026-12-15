import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { type AiRequest, type AiResult, searchThenReport } from "./claude";

// 旅途記錄的「AI 整理」（#122）：AI 讀使用者寫的短文或貼的網址，整理出這個地方是什麼、
// 一段說明，以及景點卡的基本欄位（一句話簡介、區域、官網）。只產出建議，使用者確認後才寫入。

export const recordAssistKinds = ["sight", "meal", "shopping", "activity", "free"] as const;

export const recordAssistOutputSchema = z.object({
  title: z.string().describe("項目名稱，繁體中文（台灣用語）；連鎖店寫出分店名"),
  kind: z.enum(recordAssistKinds).describe("類型：景點 sight、餐廳 meal、購物 shopping、活動 activity、自由活動 free"),
  place: z
    .string()
    .nullable()
    .describe("地點：可在地圖上搜尋到的名稱（原文或英文名稱加城市，例如「Pastéis de Belém Lisboa」）；沒有特定地點時為 null"),
  description: z
    .string()
    .describe("兩三句補充說明，寫給以後再來的自己看：這是什麼地方、特色、值得注意的事；不要寫營業時間或票價，不要編造"),
  blurb: z.string().nullable().describe("景點卡的一句話簡介（30 字內）；不確定時為 null"),
  area: z.string().nullable().describe("所在區域或街區（例如「貝倫區」）；不確定時為 null"),
  website: z.string().nullable().describe("官方網站網址（https:// 開頭）；只有讀到或查到確定的官網才填，否則為 null"),
});
export type RecordAssistOutput = z.infer<typeof recordAssistOutputSchema>;

export interface RecordAssistModel {
  fill(input: AiRequest): Promise<AiResult<RecordAssistOutput>>;
}

export function claudeRecordAssistModel(client = new Anthropic()): RecordAssistModel {
  return {
    fill: (input) =>
      searchThenReport(client, recordAssistOutputSchema, {
        ...input,
        toolName: "save_record_assist",
        toolDescription: "回報整理好的地點資料（名稱、類型、地點、說明、景點卡欄位）。查完資料後呼叫一次。",
        maxSearches: 3,
        maxFetches: 2,
        maxTokens: 8000,
      }),
  };
}

export function recordAssistModelFromEnv(): RecordAssistModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeRecordAssistModel() : null;
}
