import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { transitModes } from "@/db/json-types";

import { type AiRequest, type AiResult, structuredCall } from "./claude";

// 建立行程前的 AI 草案：從出發地往返的日期、城市與晚數、每個城市的推薦景點。

const arrival = z
  .object({ mode: z.enum(transitModes), note: z.string().describe("交通方式與大約時間，例如「火車約 3 小時」") })
  .nullable()
  .describe("從上一個城市過來的方式；第一個城市為 null");

/** AI 回傳的格式。 */
export const draftOutputSchema = z.object({
  title: z.string().describe("行程名稱，繁體中文，簡短有味道，例如「葡萄牙慢旅」"),
  summary: z.string().describe("兩三句說明這個草案的想法"),
  period: z.object({
    departDate: z.string().describe("從出發地機場出發的日期（當地時間），YYYY-MM-DD"),
    arriveDate: z.string().describe("抵達第一個城市的日期（目的地當地時間），長途航班常是隔天，YYYY-MM-DD"),
    returnDate: z.string().describe("離開最後一個城市、搭回程的日期，等於抵達日加總晚數，YYYY-MM-DD"),
    homeDate: z.string().describe("回到出發地機場的日期（出發地當地時間），常是隔天，YYYY-MM-DD"),
    nights: z.number().int().describe("在目的地的總晚數，等於各城市晚數加總"),
    reason: z.string().describe("為什麼建議這段期間（季節、天氣、節慶、人潮），繁體中文"),
    outboundNote: z.string().describe("去程的大致方式與時間，例如「經伊斯坦堡轉機，約 17 小時，隔天上午抵達」；不要編造班次"),
    returnNote: z.string().describe("回程的大致方式與時間；不要編造班次"),
  }),
  cities: z
    .array(
      z.object({
        city: z.string().describe("城市名稱，繁體中文（台灣用語）"),
        localName: z.string().describe("城市的當地文字名稱，例如 Lisboa、Αθήνα、広島"),
        englishName: z.string().describe("城市的英文名稱，例如 Lisbon、Athens、Hiroshima"),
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
  arrangementPlans: z
    .array(
      z.object({
        index: z.number().int().describe("已確定安排的編號（請求中的 #編號）"),
        plan: z
          .string()
          .describe(
            "依這筆安排的確定時間，寫出當天怎麼銜接：例如航班抵達後怎麼到市區、要幾點出發去機場或車站、交通方式與大約時間；住宿寫怎麼從車站或機場過去。一兩句，繁體中文",
          ),
      }),
    )
    .describe("每一筆已確定的安排各一項；沒有已確定的安排時為空陣列"),
});
export type DraftOutput = z.infer<typeof draftOutputSchema>;

/**
 * 存在資料庫的草案：AI 的內容加上使用者的勾選與自己加的景點。
 * period.startDate 是抵達第一個城市（第一晚）的日期；離家日與回到家日以相差天數記錄，
 * 使用者改晚數或出發日時一起移動。早期的草案沒有這些欄位，以預設值補上。
 */
export const draftContentSchema = z.object({
  title: z.string(),
  summary: z.string(),
  period: z.object({
    startDate: z.iso.date(),
    nights: z.number().int().min(1),
    reason: z.string(),
    arriveOffset: z.number().int().min(0).max(3).default(0),
    homeOffset: z.number().int().min(0).max(3).default(0),
    outboundNote: z.string().default(""),
    returnNote: z.string().default(""),
  }),
  cities: z.array(
    z.object({
      city: z.string().min(1),
      localName: z.string().default(""),
      englishName: z.string().default(""),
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
  /** AI 依已確定的安排寫的銜接方式（以安排的識別碼對應）。早期的草案沒有這個欄位。 */
  arrangementPlans: z.array(z.object({ arrangementId: z.string(), plan: z.string() })).default([]),
});
export type DraftContent = z.infer<typeof draftContentSchema>;
export type DraftContentInput = z.input<typeof draftContentSchema>;

export type DraftRequest = AiRequest;

export interface DraftModel {
  propose(input: DraftRequest): Promise<AiResult<DraftOutput>>;
}

export function claudeDraftModel(client = new Anthropic()): DraftModel {
  return { propose: (input) => structuredCall(client, draftOutputSchema, input) };
}

export function draftModelFromEnv(): DraftModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeDraftModel() : null;
}
