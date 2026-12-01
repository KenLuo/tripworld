"use server";

import { redirect } from "next/navigation";

import { AiQuotaError } from "@/ai/quota";
import { requestSkeletonProposal, type SkeletonInput } from "@/ai/skeleton";
import { AiUnavailableError, skeletonModelFromEnv } from "@/ai/skeleton-model";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { placesProviderFromEnv } from "@/places/provider";
import { ProposalError } from "@/proposals/engine";
import { TripRuleError } from "@/trip/core";

import type { ActionResult } from "./action-utils";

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
