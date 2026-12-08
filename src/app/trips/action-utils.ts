import { refresh } from "next/cache";

import { type Actor, assertCanOnTrip, PermissionError, type TripAction } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import type { AcceptOutcome } from "@/proposals/engine";
import { TripRuleError } from "@/trip/core";

// Server Action 共用的流程（不是 Server Action 本身）。

export type ActionResult = { error?: string; message?: string };

/** 會採用提案的動作另外回報變動了哪些天與項目，畫面據此跳到那一天並標示。 */
export type AcceptResult = ActionResult & { outcome?: AcceptOutcome };

/** 執行寫入；規則或權限錯誤轉成可顯示的訊息，成功後重新整理畫面資料。 */
export async function run(work: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const message = await work();
    refresh();
    return message ? { message } : {};
  } catch (error) {
    if (error instanceof TripRuleError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

/** 重新讀取登入身分並經權限模組檢查，不信任畫面傳來的任何身分。 */
export async function authorize(tripId: string, action: TripAction): Promise<Extract<Actor, { kind: "user" }>> {
  const actor = await getActor();
  await assertCanOnTrip(getDb(), actor, tripId, action);
  return actor as Extract<Actor, { kind: "user" }>;
}
