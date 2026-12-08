"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { requestLodgingAdvice, requestPlaceCards } from "@/ai/cards";
import { cardsModelFromEnv } from "@/ai/cards-model";
import { requestItemConsult } from "@/ai/consult";
import { consultModelFromEnv } from "@/ai/consult-model";
import { type DailyTarget, requestDailyProposal } from "@/ai/daily";
import { continueDailyBatch, DailyBatchError, finishDailyBatch, rerunBatchSegment, startDailyBatch } from "@/ai/daily-batch";
import { dailyModelFromEnv } from "@/ai/daily-model";
import { requestPlaceIntake } from "@/ai/intake";
import { intakeModelFromEnv } from "@/ai/intake-model";
import { AiQuotaError } from "@/ai/quota";
import { requestSkeletonProposal, type SkeletonInput } from "@/ai/skeleton";
import { AiUnavailableError, skeletonModelFromEnv } from "@/ai/skeleton-model";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { placesProviderFromEnv } from "@/places/provider";
import { type AcceptOutcome, autoAcceptIfFirstTime, ProposalError } from "@/proposals/engine";
import { addVariant, TripRuleError } from "@/trip/core";

import { proposalViews, type ProposalView } from "./[tripId]/proposals/view";
import { type AcceptResult, type ActionResult, authorize, run } from "./action-utils";

// 請 AI 提出城市與天數的骨架。AI 只產生提案；權限（trip.useAi）與每日次數由 ai 模組檢查。
export async function requestSkeletonAction(tripId: string, input: SkeletonInput): Promise<ActionResult> {
  try {
    await requestSkeletonProposal(
      getDb(),
      { model: skeletonModelFromEnv(), places: placesProviderFromEnv() },
      await getActor(),
      tripId,
      input,
    );
  } catch (error) {
    if (
      error instanceof AiUnavailableError ||
      error instanceof AiQuotaError ||
      error instanceof ProposalError ||
      error instanceof PermissionError ||
      error instanceof TripRuleError
    ) {
      return { error: error.message };
    }
    throw error;
  }
  redirect(`/trips/${tripId}/proposals`);
}

/** AI 呼叫的錯誤中，可以直接顯示給使用者的。 */
function aiErrorMessage(error: unknown) {
  if (
    error instanceof AiUnavailableError ||
    error instanceof AiQuotaError ||
    error instanceof ProposalError ||
    error instanceof PermissionError ||
    error instanceof TripRuleError
  ) {
    return error.message;
  }
  return null;
}

/** 卡片的 AI 諮詢：針對某一項提出調整。結果是提案，直接回傳給卡片在原頁面確認。 */
export async function requestItemConsultAction(
  tripId: string,
  itemId: string,
  instruction: string,
): Promise<ActionResult & { proposal?: ProposalView }> {
  try {
    const actor = await getActor();
    const proposalId = await requestItemConsult(
      getDb(),
      { model: consultModelFromEnv(), places: placesProviderFromEnv() },
      actor,
      tripId,
      itemId,
      instruction,
    );
    const [proposal] = await proposalViews(getDb(), actor, tripId, proposalId);
    return { proposal };
  } catch (error) {
    const message = aiErrorMessage(error);
    if (message) return { error: message };
    throw error;
  }
}

/**
 * 請 AI 排整個城市段或單一天。第一次排（原本空白的日子）直接採用，回傳變動讓畫面標示；
 * 其他情況成為提案，轉到「AI 提案」分頁勾選。
 */
export async function requestDailyAction(tripId: string, target: DailyTarget, preferences: string): Promise<AcceptResult> {
  let outcome: AcceptOutcome | null;
  try {
    const db = getDb();
    const actor = await getActor();
    const proposalId = await requestDailyProposal(db, { model: dailyModelFromEnv(), places: placesProviderFromEnv() }, actor, tripId, target, preferences);
    outcome = await autoAcceptIfFirstTime(db, actor, proposalId);
  } catch (error) {
    const message = aiErrorMessage(error);
    if (message) return { error: message };
    throw error;
  }
  if (!outcome) redirect(`/trips/${tripId}/proposals`);
  refresh();
  return { message: "AI 排好了，已直接採用；有變動的項目已標示出來", outcome };
}

/** 新增備案並請 AI 排這個備案的內容。新備案是空的，排好直接採用。 */
export async function addVariantWithAiAction(
  tripId: string,
  dayId: string,
  input: { label: string; condition?: string; summary?: string },
  preferences: string,
): Promise<AcceptResult & { variantId?: string }> {
  const db = getDb();
  let variantId: string;
  try {
    const actor = await authorize(tripId, "trip.useAi");
    variantId = await addVariant(db, tripId, actor.userId, dayId, {
      label: input.label.trim(),
      condition: input.condition?.trim() || undefined,
      summary: input.summary?.trim() || undefined,
    });
  } catch (error) {
    const message = aiErrorMessage(error);
    if (message) return { error: message };
    throw error;
  }
  let outcome: AcceptOutcome | null;
  try {
    const actor = await getActor();
    const proposalId = await requestDailyProposal(db, { model: dailyModelFromEnv(), places: placesProviderFromEnv() }, actor, tripId, { variantId }, preferences);
    outcome = await autoAcceptIfFirstTime(db, actor, proposalId);
  } catch (error) {
    const message = aiErrorMessage(error);
    refresh();
    if (message) return { error: `備案已建立，但 AI 沒有排成功：${message}`, variantId };
    throw error;
  }
  refresh();
  if (!outcome) return { message: "備案已建立，AI 的安排在「AI 提案」分頁等你確認", variantId };
  return { message: "備案已建立，AI 排好了並直接採用", outcome, variantId };
}

/**
 * 請 AI 為還沒有景點卡的地點寫卡（T15）；可只寫指定的地點。
 * 新寫的卡一律是「第一次」，直接採用；萬一不是，轉到「AI 提案」分頁勾選。
 */
export async function requestCardsAction(tripId: string, placeIds?: string[]): Promise<AcceptResult> {
  let result: { outcome: AcceptOutcome | null; count: number };
  try {
    const db = getDb();
    const actor = await getActor();
    const { proposalId } = await requestPlaceCards(db, { model: cardsModelFromEnv(), places: placesProviderFromEnv() }, actor, tripId, placeIds);
    const outcome = await autoAcceptIfFirstTime(db, actor, proposalId);
    const [row] = await proposalViews(db, actor, tripId, proposalId);
    result = { outcome, count: row?.changes.length ?? 0 };
  } catch (error) {
    const message = aiErrorMessage(error);
    if (message) return { error: message };
    throw error;
  }
  if (!result.outcome) redirect(`/trips/${tripId}/proposals`);
  refresh();
  return { message: `AI 寫好 ${result.count} 張景點卡，已直接採用`, outcome: result.outcome };
}

const monthDay = (date: string | null) => {
  if (!date) return "行程";
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
};

/**
 * 未排入：貼上地圖連結或名稱，由 AI 查資料寫成一項；schedule 為真時同時排進最順路的一天與時段。
 * 是使用者按下的動作，AI 的提案建立後直接採用（可在「AI 提案」整批還原）。
 */
export async function addPlaceWithAiAction(tripId: string, input: string, schedule: boolean): Promise<AcceptResult> {
  try {
    const result = await requestPlaceIntake(
      getDb(),
      { model: intakeModelFromEnv(), places: placesProviderFromEnv() },
      await getActor(),
      tripId,
      input,
      { schedule },
    );
    refresh();
    const head = result.scheduled
      ? `已把「${result.title}」排進 ${monthDay(result.outcome.firstDate)}${result.reason ? `：${result.reason}` : ""}`
      : schedule
        ? `AI 找不到合適的日子，「${result.title}」先放在未排入${result.reason ? `：${result.reason}` : ""}`
        : `已把「${result.title}」加入未排入`;
    return { message: result.notice ? `${head}（${result.notice}）` : head, outcome: result.outcome };
  } catch (error) {
    const message = aiErrorMessage(error);
    if (message) return { error: message };
    throw error;
  }
}

// 請 AI 建議某個城市段的住宿（T15）。住宿建議是參考資料，存好後留在原頁面。
export async function requestLodgingAction(tripId: string, segmentId: string, preferences: string): Promise<ActionResult> {
  return run(async () => {
    try {
      await requestLodgingAdvice(getDb(), { model: cardsModelFromEnv(), places: placesProviderFromEnv() }, await getActor(), tripId, segmentId, preferences);
    } catch (error) {
      if (error instanceof AiUnavailableError || error instanceof AiQuotaError || error instanceof ProposalError) {
        throw new TripRuleError(error.message);
      }
      throw error;
    }
    return "AI 已提出住宿建議";
  });
}

// 一鍵排整趟每日行程（T14 延伸）：開始、繼續、重新排一段、結束。實際逐段排由路由處理器
// `/api/trips/[tripId]/daily-batch` 執行；這裡只做快速的狀態變更與預檢。
async function batchStep(work: () => Promise<string>): Promise<ActionResult> {
  return run(async () => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DailyBatchError || error instanceof ProposalError) throw new TripRuleError(error.message);
      throw error;
    }
  });
}

/** 開始一鍵排；指定 segmentId 時只排那一個城市段（每日畫面排超過 7 天的城市段）。 */
export async function startDailyBatchAction(tripId: string, preferences: string, segmentId?: string): Promise<ActionResult> {
  return batchStep(async () => {
    await startDailyBatch(getDb(), await getActor(), tripId, preferences, new Date(), segmentId);
    return "開始排了";
  });
}

export async function continueDailyBatchAction(tripId: string): Promise<ActionResult> {
  return batchStep(async () => {
    const n = await continueDailyBatch(getDb(), await getActor(), tripId);
    return `繼續排剩下的 ${n} 段`;
  });
}

export async function rerunBatchSegmentAction(tripId: string, position: number): Promise<ActionResult> {
  return batchStep(async () => {
    await rerunBatchSegment(getDb(), await getActor(), tripId, position);
    return "重新排這一段";
  });
}

export async function finishDailyBatchAction(tripId: string): Promise<ActionResult> {
  return batchStep(async () => {
    await finishDailyBatch(getDb(), await getActor(), tripId);
    return "已結束這次一鍵排行程";
  });
}
