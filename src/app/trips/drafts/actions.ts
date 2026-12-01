"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { createTripFromDraft, type DraftInputValues, editDraft, getDraft, reviseDraft, revertDraft, startDraft } from "@/ai/draft";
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

export type DraftResult = { error?: string; content?: DraftContent; usage?: UsageTotals | null };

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

export async function startDraftAction(input: DraftInputValues): Promise<DraftResult> {
  let draftId: string;
  try {
    draftId = await startDraft(getDb(), { model: draftModelFromEnv(), places: null }, await getActor(), input);
  } catch (error) {
    return { error: shown(error) };
  }
  redirect(`/trips/drafts/${draftId}`);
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
