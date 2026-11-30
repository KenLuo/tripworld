"use server";

import { refresh } from "next/cache";

import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { placesProviderFromEnv } from "@/places/provider";
import { TripRuleError } from "@/trip/core";
import { addWish, removeWish, updateWish } from "@/wishes/wishes";

import type { ActionResult } from "../trips/action-utils";

// 願望清單的寫入動作：每次重新讀取登入身分，條目的歸屬由 wishes 模組經權限模組檢查。

async function run(work: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const message = await work();
    refresh();
    return message ? { message } : {};
  } catch (error) {
    if (error instanceof TripRuleError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

export async function addWishAction(input: { text: string; note?: string; tags?: string[] }) {
  return run(async () => {
    const result = await addWish(getDb(), placesProviderFromEnv(), await getActor(), input);
    return result.notice;
  });
}

export async function updateWishAction(
  wishId: string,
  changes: { note?: string | null; tags?: string[]; status?: "open" | "done" },
) {
  return run(async () => updateWish(getDb(), await getActor(), wishId, changes));
}

export async function removeWishAction(wishId: string) {
  return run(async () => removeWish(getDb(), await getActor(), wishId));
}
