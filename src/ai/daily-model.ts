import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { timeSlots, transitModes } from "@/db/json-types";

import { type AiRequest, type AiResult, structuredCall } from "./claude";

// 每日提案（T14）：依城市段或單一天，請 AI 排出每天的項目、如何抵達、當日標題與說明。

const itemKinds = ["meal", "sight", "shopping", "transit", "activity", "free", "note"] as const;

export const dailyOutputSchema = z.object({
  summary: z.string().describe("一兩句說明這次的安排，繁體中文"),
  days: z
    .array(
      z.object({
        variantId: z.string().describe("這一天的方括號識別碼（主行程）"),
        title: z.string().describe("當日標題，簡短，例如「貝倫區的大航海時代」"),
        summary: z.string().describe("當日說明，一兩句：節奏、重點、注意事項"),
        items: z
          .array(
            z.object({
              existingItemId: z
                .string()
                .nullable()
                .describe("使用既有項目（這一天已排的，或未排入的）時填它的識別碼；新項目為 null"),
              kind: z.enum(itemKinds),
              title: z.string().describe("名稱，繁體中文；使用既有項目時照抄原名稱"),
              description: z.string().describe("一兩句說明或小提醒；沒有就空字串"),
              slot: z.enum(timeSlots).nullable().describe("時段；不要給精確時刻，沒把握就 null"),
              place: z.string().nullable().describe("地點名稱（會查詢地圖驗證）；沒有特定地點為 null"),
              isKey: z.boolean().describe("是否為當日重點（每天最多一兩個）"),
              arrival: z
                .object({ mode: z.enum(transitModes), note: z.string().describe("大約怎麼去、多久；不要編造班次") })
                .nullable()
                .describe("從上一個地點怎麼到這裡；第一項或不需要時為 null"),
            }),
          )
          .describe("依當天的順序"),
      }),
    )
    .describe("每一天的安排，依日期順序"),
});
export type DailyOutput = z.infer<typeof dailyOutputSchema>;

export interface DailyModel {
  propose(input: AiRequest): Promise<AiResult<DailyOutput>>;
}

export function claudeDailyModel(client = new Anthropic()): DailyModel {
  return { propose: (input) => structuredCall(client, dailyOutputSchema, input) };
}

export function dailyModelFromEnv(): DailyModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeDailyModel() : null;
}
