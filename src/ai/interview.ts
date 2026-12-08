import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { z } from "zod";

import type { Db } from "@/db/client";
import { tripDrafts } from "@/db/schema";
import { TripRuleError } from "@/trip/core";

import { type AiRequest, type AiResult, AiUnavailableError, structuredCall } from "./claude";
import { runModel } from "./usage";

// 擬草案前的提問引導：AI 每輪問一題、給幾個選項（可以多選，也可以自己寫或跳過），
// 下一題依前面的回答調整。每十輪由使用者決定要不要再問十輪，或直接請 AI 擬草案。
// 提問只需要判斷該問什麼，所以用較快、較便宜的 Sonnet；不計入每日 AI 次數，但照樣記用量與費用。

export const INTERVIEW_MODEL = "claude-sonnet-5-5";
/** 每幾輪停下來問使用者要不要繼續。 */
export const INTERVIEW_BATCH = 10;
/** 一份草案最多問幾輪（避免無限問下去）。 */
export const INTERVIEW_MAX = 50;

export const INTERVIEW_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問。在替一個台灣家庭擬旅行草案之前，你要用提問幫他們把想法想清楚、做出決定。

每次只問一題：
- 問會實質影響草案的事：節奏（每天走多少、要不要留白）、住宿（換幾次、地段、類型）、交通（租車、火車、包車）、預算的取捨、必去與可以放棄的、同行者的體力與興趣、季節與天氣的取捨、城市的取捨與順序、用餐習慣、特殊活動。
- 依前面的回答往下問，越問越具體；不要重複問已經知道的事（包括條件裡已經寫的、已確定的安排已經決定的）。
- 給 3 到 6 個具體、互不重疊的選項，讓人可以直接勾選；使用者可以多選，也可以自己寫或跳過，所以不需要「其他」選項。
- 題目與選項用繁體中文（台灣用語），題目一句話、選項簡短。
- 附一句說明這題為什麼重要（會影響草案的哪個部分）。
- 如果重要的事都問清楚了，可以把 done 設為 true 表示不用再問（這時 question 與 options 可以留空）。`;

export const interviewOutputSchema = z.object({
  done: z.boolean().describe("重要的事都已經問清楚，不需要再問時為 true"),
  question: z.string().describe("這一輪的問題"),
  why: z.string().describe("一句話說明這題會影響草案的哪個部分"),
  options: z.array(z.string()).describe("3 到 6 個選項"),
});
export type InterviewOutput = z.infer<typeof interviewOutputSchema>;

export const interviewRoundSchema = z.object({
  question: z.string().min(1),
  why: z.string().default(""),
  options: z.array(z.string().min(1)).min(1).max(8),
  /** 尚未回答為 null。 */
  answer: z
    .object({
      chosen: z.array(z.string()),
      other: z.string().default(""),
      skipped: z.boolean().default(false),
    })
    .nullable(),
});
export type InterviewRound = z.infer<typeof interviewRoundSchema>;

export function parseInterview(value: unknown): InterviewRound[] {
  const parsed = z.array(interviewRoundSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export interface InterviewModel {
  ask(input: AiRequest): Promise<AiResult<InterviewOutput>>;
}

export function claudeInterviewModel(client = new Anthropic()): InterviewModel {
  return {
    ask: (input) => structuredCall(client, interviewOutputSchema, { ...input, model: INTERVIEW_MODEL, effort: "low", maxTokens: 4000 }),
  };
}

export function interviewModelFromEnv(): InterviewModel | null {
  return process.env.ANTHROPIC_API_KEY ? claudeInterviewModel() : null;
}

/** 問答整理成給 AI 看的文字（擬草案與下一題共用）。跳過與未回答的不列。 */
export function describeInterview(rounds: InterviewRound[]) {
  const lines: string[] = [];
  for (const round of rounds) {
    if (!round.answer || round.answer.skipped) continue;
    const picked = [...round.answer.chosen, round.answer.other.trim()].filter(Boolean);
    if (picked.length === 0) continue;
    lines.push(`- 問：${round.question}\n  答：${picked.join("；")}`);
  }
  return lines.join("\n");
}

/** 目前的狀態：等待回答的題目、已答幾輪、是否到了要問「要不要再問十輪」的時候。 */
export function interviewState(rounds: InterviewRound[]) {
  const answered = rounds.filter((r) => r.answer).length;
  const pending = rounds.length > 0 && !rounds[rounds.length - 1].answer ? rounds[rounds.length - 1] : null;
  return {
    answered,
    pending,
    atCheckpoint: !pending && answered > 0 && answered % INTERVIEW_BATCH === 0,
    atMax: rounds.length >= INTERVIEW_MAX,
  };
}

export type InterviewDeps = { model: InterviewModel | null };

/**
 * 請 AI 出下一題並存進草案（呼叫端已確認草案屬於登入者且尚未建立行程）。
 * 已經有等待回答的題目就直接回傳它；AI 認為不用再問時回傳 null。
 */
export async function askNext(
  db: Db,
  deps: InterviewDeps,
  context: { userId: string; draftId: string; background: string; rounds: InterviewRound[] },
): Promise<InterviewRound | null> {
  const state = interviewState(context.rounds);
  if (state.pending) return state.pending;
  if (state.atMax) throw new TripRuleError(`已經問了 ${INTERVIEW_MAX} 輪，請直接請 AI 擬草案`);
  if (!deps.model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const model = deps.model;
  const history = context.rounds
    .map((r, i) => {
      const a = r.answer;
      const answer = !a ? "（未回答）" : a.skipped ? "（跳過）" : [...a.chosen, a.other.trim()].filter(Boolean).join("；") || "（沒有選）";
      return `${i + 1}. ${r.question}\n   選項：${r.options.join("／")}\n   回答：${answer}`;
    })
    .join("\n");
  const request = `${context.background}\n\n${history ? `已經問過的題目與回答：\n${history}` : "還沒有問過任何題目。"}\n\n請問第 ${context.rounds.length + 1} 題。`;
  const { output } = await runModel(db, { userId: context.userId, tripId: null, draftId: context.draftId, feature: "interview" }, () =>
    model.ask({ instructions: INTERVIEW_INSTRUCTIONS, request }),
  );
  const options = [...new Set(output.options.map((o) => o.trim()).filter(Boolean))].slice(0, 8);
  if (output.done || !output.question.trim() || options.length === 0) return null;
  const round: InterviewRound = { question: output.question.trim(), why: output.why.trim(), options, answer: null };
  await db
    .update(tripDrafts)
    .set({ interview: [...context.rounds, round], updatedAt: new Date() })
    .where(eq(tripDrafts.id, context.draftId));
  return round;
}

export const interviewAnswerSchema = z.object({
  chosen: z.array(z.string().trim().min(1).max(200)).max(8),
  other: z.string().trim().max(500).default(""),
  skipped: z.boolean().default(false),
});
export type InterviewAnswer = z.input<typeof interviewAnswerSchema>;

/** 回答目前等待中的題目；選項只接受題目給的。回傳更新後的問答。 */
export function applyAnswer(rounds: InterviewRound[], raw: InterviewAnswer): InterviewRound[] {
  const parsed = interviewAnswerSchema.safeParse(raw);
  if (!parsed.success) throw new TripRuleError("回答的格式不正確");
  const state = interviewState(rounds);
  if (!state.pending) throw new TripRuleError("目前沒有等待回答的題目");
  const answer = parsed.data;
  const chosen = answer.skipped ? [] : answer.chosen.filter((c) => state.pending!.options.includes(c));
  if (!answer.skipped && chosen.length === 0 && !answer.other) throw new TripRuleError("請至少選一個選項、自己寫，或跳過這題");
  const next = [...rounds];
  next[next.length - 1] = { ...state.pending, answer: { chosen, other: answer.skipped ? "" : answer.other, skipped: answer.skipped } };
  return next;
}
