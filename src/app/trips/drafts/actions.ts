"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  answerDraftQuestion,
  createDraftShell,
  createTripFromDraft,
  type DraftInputValues,
  editDraft,
  generateDraft,
  getDraft,
  nextDraftQuestion,
  reviseDraft,
  revertDraft,
} from "@/ai/draft";
import { type InterviewAnswer, interviewModelFromEnv, type InterviewRound } from "@/ai/interview";
import type { DraftContent } from "@/ai/draft-model";
import { draftModelFromEnv } from "@/ai/draft-model";
import { AiQuotaError } from "@/ai/quota";
import type { UsageTotals } from "@/ai/usage-types";
import { AiUnavailableError } from "@/ai/skeleton-model";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { PlacesProviderError, placesProviderFromEnv } from "@/places/provider";
import { TripRuleError } from "@/trip/core";

// 行程草案的 Server Action。草案只屬於建立者；歸屬由 ai/draft 以登入身分檢查，不信任畫面傳來的身分。

export type DraftResult = { error?: string; content?: DraftContent | null; usage?: UsageTotals | null };

function shown(error: unknown) {
  if (
    error instanceof AiUnavailableError ||
    error instanceof AiQuotaError ||
    error instanceof TripRuleError ||
    error instanceof PermissionError ||
    error instanceof PlacesProviderError
  ) {
    return error.message;
  }
  throw error;
}

/** 建立準備中的草案（還不呼叫 AI），接著到草案頁填已確定的安排、回答提問。 */
export async function startDraftAction(input: DraftInputValues): Promise<DraftResult> {
  let draftId: string;
  try {
    draftId = await createDraftShell(getDb(), await getActor(), input);
  } catch (error) {
    return { error: shown(error) };
  }
  redirect(`/trips/drafts/${draftId}`);
}

/** 依條件、已確定的安排與提問的回答，請 AI 擬第一版。 */
export async function generateDraftAction(draftId: string): Promise<DraftResult> {
  try {
    await generateDraft(getDb(), { model: draftModelFromEnv(), places: null }, await getActor(), draftId);
  } catch (error) {
    return { error: shown(error) };
  }
  refresh();
  return {};
}

export type InterviewResult = { error?: string; round?: InterviewRound | null; atCheckpoint?: boolean; answered?: number };

/** 請 AI 出下一題；AI 認為不用再問時 round 為 null。 */
export async function nextQuestionAction(draftId: string): Promise<InterviewResult> {
  try {
    const round = await nextDraftQuestion(getDb(), { model: interviewModelFromEnv() }, await getActor(), draftId);
    return { round };
  } catch (error) {
    return { error: shown(error) };
  }
}

/** 回答目前的題目；沒到每十輪的確認點就接著出下一題。 */
export async function answerQuestionAction(draftId: string, answer: InterviewAnswer): Promise<InterviewResult> {
  try {
    const actor = await getActor();
    const state = await answerDraftQuestion(getDb(), actor, draftId, answer);
    if (state.atCheckpoint || state.atMax) return { round: undefined, atCheckpoint: true, answered: state.answered };
    const round = await nextDraftQuestion(getDb(), { model: interviewModelFromEnv() }, actor, draftId);
    return { round, answered: state.answered };
  } catch (error) {
    return { error: shown(error) };
  }
}

export async function reviseDraftAction(draftId: string, instruction: string): Promise<DraftResult> {
  try {
    const actor = await getActor();
    await reviseDraft(getDb(), { model: draftModelFromEnv(), places: null }, actor, draftId, instruction);
    const { content, versions } = await getDraft(getDb(), actor, draftId);
    refresh();
    return { content, usage: versions[versions.length - 1]?.usage ?? null };
  } catch (error) {
    return { error: shown(error) };
  }
}

export async function editDraftAction(draftId: string, content: DraftContent): Promise<DraftResult> {
  try {
    await editDraft(getDb(), await getActor(), draftId, content);
    return {};
  } catch (error) {
    return { error: shown(error) };
  }
}

export async function revertDraftAction(draftId: string, version: number): Promise<DraftResult> {
  try {
    const actor = await getActor();
    await revertDraft(getDb(), actor, draftId, version);
    const { content } = await getDraft(getDb(), actor, draftId);
    refresh();
    return { content };
  } catch (error) {
    return { error: shown(error) };
  }
}

export async function createTripFromDraftAction(draftId: string): Promise<DraftResult> {
  let tripId: string;
  try {
    tripId = await createTripFromDraft(getDb(), { places: placesProviderFromEnv() }, await getActor(), draftId);
  } catch (error) {
    return { error: shown(error) };
  }
  redirect(`/trips/${tripId}`);
}
