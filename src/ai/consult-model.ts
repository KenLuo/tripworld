import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { timeSlots } from "@/db/json-types";

import { type AiRequest, type AiResult, structuredCall } from "./claude";

// 單一項目的 AI 諮詢：使用者對某張卡片說想怎麼改，AI 回傳要做的變更。
// 天數不變時只改這一項（必要時連帶同一天的少數項目）；天數改變時連城市段一起通盤調整。

const itemKinds = ["meal", "sight", "shopping", "transit", "activity", "free", "note"] as const;

export const consultOutputSchema = z.object({
  summary: z.string().describe("一兩句說明這次調整，繁體中文"),
  changesNights: z.boolean().describe("是否需要改變城市段或晚數"),
  segments: z
    .array(
      z.object({
        segmentId: z.string().nullable().describe("既有城市段的識別碼（方括號內）；新城市為 null"),
        city: z.string().describe("城市名稱，繁體中文"),
        localName: z.string().describe("城市的當地文字名稱"),
        englishName: z.string().describe("城市的英文名稱"),
        nights: z.number().int(),
        reason: z.string().describe("為什麼這樣安排"),
      }),
    )
    .nullable()
    .describe("changesNights 為 true 時，依旅行順序列出調整後的全部城市段；否則為 null"),
  changes: z
    .array(
      z.object({
        op: z.enum(["update_item", "add_item", "remove_item", "move_item"]),
        itemId: z.string().nullable().describe("要修改、移除或移動的項目識別碼；新增時為 null"),
        variantId: z
          .string()
          .nullable()
          .describe("新增或移動到哪一天（那一天的方括號識別碼）；null 代表放進未排入。修改與移除時為 null"),
        kind: z.enum(itemKinds).nullable().describe("新增時必填；修改時不改為 null"),
        title: z.string().nullable().describe("名稱；修改時不改為 null"),
        description: z.string().nullable().describe("說明；不改為 null"),
        slot: z.enum(timeSlots).nullable().describe("時段；不改為 null。不要給精確時刻"),
        place: z.string().nullable().describe("地點名稱（會查詢地圖驗證）；不改為 null"),
      }),
    )
    .describe("對每日項目的變更，依套用順序"),
});
export type ConsultOutput = z.infer<typeof consultOutputSchema>;

export type ConsultRequest = AiRequest;

export interface ConsultModel {
  propose(input: ConsultRequest): Promise<AiResult<ConsultOutput>>;
}

export function claudeConsultModel(client = new Anthropic()): ConsultModel {
  return { propose: (input) => structuredCall(client, consultOutputSchema, { ...input, maxTokens: 16000 }) };
}

export function consultModelFromEnv(): ConsultModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeConsultModel() : null;
}
