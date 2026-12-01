import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { transitModes } from "@/db/json-types";

import { structuredCall } from "./claude";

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
  return { propose: (input) => structuredCall(client, draftOutputSchema, input) };
}

export function draftModelFromEnv(): DraftModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeDraftModel() : null;
}
