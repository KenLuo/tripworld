import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { type AiRequest, type AiResult, searchThenReport } from "./claude";

// T15：景點卡與住宿建議。兩者都先用網路搜尋查最新資料，再以固定格式回報。

export const cardsOutputSchema = z.object({
  cards: z
    .array(
      z.object({
        placeId: z.string().describe("地點的方括號識別碼"),
        area: z.string().describe("區域標籤，例如「貝倫區」「辛特拉（當日來回）」"),
        isMustSee: z.boolean().describe("是否必訪"),
        blurb: z.string().describe("一句話簡介，30 字內"),
        sections: z
          .array(z.object({ label: z.string().describe("小標，例如「看點」「歷史」「怎麼逛」"), body: z.string().describe("兩三句") }))
          .describe("二到四段介紹"),
        tips: z.array(z.string()).describe("二到四個實用小撇步"),
        ticketInfo: z.string().nullable().describe("門票，例如「成人 €12，65 歲以上 €6」；查不到就 null"),
        hoursInfo: z.string().nullable().describe("開放時間與公休日；查不到就 null"),
        website: z.string().nullable().describe("官方網站的完整網址（https://…）；確認是官方網站才填，查不到就 null"),
      }),
    )
    .describe("每個地點一張景點卡"),
});
export type CardsOutput = z.infer<typeof cardsOutputSchema>;

export const lodgingOutputSchema = z.object({
  summary: z.string().describe("一兩句說明這個城市怎麼選住宿"),
  areas: z
    .array(
      z.object({
        name: z.string().describe("區域名稱"),
        why: z.string().describe("為什麼適合：交通、氣氛、離景點多遠"),
        caveat: z.string().describe("要注意的地方（坡、吵、遠）；沒有就空字串"),
      }),
    )
    .describe("建議的住宿區域，二到三個，依推薦順序"),
  hotels: z
    .array(
      z.object({
        name: z.string().describe("飯店名稱，附當地或英文名稱，方便查詢"),
        area: z.string().describe("屬於哪個建議區域"),
        why: z.string().describe("推薦理由，一兩句"),
        priceBand: z.enum(["budget", "mid", "upscale", "luxury"]).describe("大致價位帶：budget 平價、mid 中價、upscale 中高價、luxury 高價"),
        distanceNote: z.string().describe("到主要景點或車站的距離，例如「到羅西歐廣場步行 5 分鐘」"),
      }),
    )
    .describe("候選飯店，四到六家，分散在建議區域"),
});
export type LodgingOutput = z.infer<typeof lodgingOutputSchema>;

export interface CardsModel {
  writeCards(input: AiRequest): Promise<AiResult<CardsOutput>>;
  adviseLodging(input: AiRequest): Promise<AiResult<LodgingOutput>>;
}

export function claudeCardsModel(client = new Anthropic()): CardsModel {
  return {
    writeCards: (input) =>
      searchThenReport(client, cardsOutputSchema, {
        ...input,
        toolName: "save_place_cards",
        toolDescription: "回報整理好的景點卡。查完資料後呼叫一次，包含全部地點。",
        maxSearches: 8,
      }),
    adviseLodging: (input) =>
      searchThenReport(client, lodgingOutputSchema, {
        ...input,
        toolName: "save_lodging_advice",
        toolDescription: "回報住宿區域與候選飯店的建議。查完資料後呼叫一次。",
        maxSearches: 5,
      }),
  };
}

export function cardsModelFromEnv(): CardsModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeCardsModel() : null;
}
