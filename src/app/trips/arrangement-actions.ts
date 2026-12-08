"use server";

import { refresh } from "next/cache";

import {
  addDraftArrangements,
  confirmDraftArrangement,
  removeDraftArrangement,
  updateDraftArrangement,
} from "@/ai/draft";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { addTripArrangement, confirmTripArrangement, removeTripArrangement, updateTripArrangement } from "@/bookings/bookings";
import { getDb } from "@/db/client";
import { PlacesProviderError, placesProviderFromEnv } from "@/places/provider";
import { TripRuleError } from "@/trip/core";

// 已確定的安排（草案與行程共用）的 Server Action。
// 草案的歸屬、行程的權限都由下層以登入身分檢查，不信任畫面傳來的身分。

export type ArrangementTarget = { kind: "draft" | "trip"; id: string };
export type ArrangementResult = { error?: string };

async function run(work: () => Promise<unknown>): Promise<ArrangementResult> {
  try {
    await work();
    refresh();
    return {};
  } catch (error) {
    if (error instanceof TripRuleError || error instanceof PermissionError || error instanceof PlacesProviderError) return { error: error.message };
    throw error;
  }
}

const deps = () => ({ places: placesProviderFromEnv() });

export async function addArrangementAction(target: ArrangementTarget, input: Record<string, unknown>) {
  return run(async () => {
    const actor = await getActor();
    if (target.kind === "draft") await addDraftArrangements(getDb(), actor, target.id, [input], "user");
    else await addTripArrangement(getDb(), deps(), actor, target.id, input);
  });
}

export async function updateArrangementAction(target: ArrangementTarget, arrangementId: string, input: Record<string, unknown>) {
  return run(async () => {
    const actor = await getActor();
    if (target.kind === "draft") await updateDraftArrangement(getDb(), actor, target.id, arrangementId, input);
    else await updateTripArrangement(getDb(), deps(), actor, target.id, arrangementId, input);
  });
}

export async function confirmArrangementAction(target: ArrangementTarget, arrangementId: string) {
  return run(async () => {
    const actor = await getActor();
    if (target.kind === "draft") await confirmDraftArrangement(getDb(), actor, target.id, arrangementId);
    else await confirmTripArrangement(getDb(), actor, target.id, arrangementId);
  });
}

export async function removeArrangementAction(target: ArrangementTarget, arrangementId: string) {
  return run(async () => {
    const actor = await getActor();
    if (target.kind === "draft") await removeDraftArrangement(getDb(), actor, target.id, arrangementId);
    else await removeTripArrangement(getDb(), actor, target.id, arrangementId);
  });
}
