"use server";

import { redirect } from "next/navigation";

import { requestLodgingAdvice, requestPlaceCards } from "@/ai/cards";
import { cardsModelFromEnv } from "@/ai/cards-model";
import { requestItemConsult } from "@/ai/consult";
import { consultModelFromEnv } from "@/ai/consult-model";
import { type DailyTarget, requestDailyProposal } from "@/ai/daily";
import { continueDailyBatch, DailyBatchError, finishDailyBatch, rerunBatchSegment, startDailyBatch } from "@/ai/daily-batch";
import { dailyModelFromEnv } from "@/ai/daily-model";
import { AiQuotaError } from "@/ai/quota";
import { requestSkeletonProposal, type SkeletonInput } from "@/ai/skeleton";
import { AiUnavailableError, skeletonModelFromEnv } from "@/ai/skeleton-model";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { placesProviderFromEnv } from "@/places/provider";
import { ProposalError } from "@/proposals/engine";
import { TripRuleError } from "@/trip/core";

import { type ActionResult, run } from "./action-utils";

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

// 卡片的 AI 諮詢：針對某一項提出調整。結果是提案，完成後到「AI 提案」分頁檢視。
export async function requestItemConsultAction(tripId: string, itemId: string, instruction: string): Promise<ActionResult> {
  try {
    await requestItemConsult(
      getDb(),
      { model: consultModelFromEnv(), places: placesProviderFromEnv() },
      await getActor(),
      tripId,
      itemId,
      instruction,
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

// 請 AI 排整個城市段或單一天的每日行程。結果是提案，完成後到「AI 提案」分頁檢視。
export async function requestDailyAction(tripId: string, target: DailyTarget, preferences: string): Promise<ActionResult> {
  try {
    await requestDailyProposal(
      getDb(),
      { model: dailyModelFromEnv(), places: placesProviderFromEnv() },
      await getActor(),
      tripId,
      target,
      preferences,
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

// 請 AI 為還沒有景點卡的地點寫卡（T15）。結果是提案。
export async function requestCardsAction(tripId: string): Promise<ActionResult> {
  try {
    await requestPlaceCards(getDb(), { model: cardsModelFromEnv(), places: placesProviderFromEnv() }, await getActor(), tripId);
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

export async function startDailyBatchAction(tripId: string, preferences: string): Promise<ActionResult> {
  return batchStep(async () => {
    await startDailyBatch(getDb(), await getActor(), tripId, preferences);
    return "開始排了";
  });
}

export async function continueDailyBatchAction(tripId: string): Promise<ActionResult> {
  return batchStep(async () => {
    const n = await continueDailyBatch(getDb(), await getActor(), tripId);
    return `繼續排剩下的 ${n} 段`;
  });
}

export async function rerunBatchSegmentAction(tripId: string, segmentId: string): Promise<ActionResult> {
  return batchStep(async () => {
    await rerunBatchSegment(getDb(), await getActor(), tripId, segmentId);
    return "重新排這一段";
  });
}

export async function finishDailyBatchAction(tripId: string): Promise<ActionResult> {
  return batchStep(async () => {
    await finishDailyBatch(getDb(), await getActor(), tripId);
    return "已結束這次一鍵排行程";
  });
}
