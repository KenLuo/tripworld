"use server";

import { refresh } from "next/cache";

import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { QUOTA_SCOPES, QuotaInputError, type QuotaScope, setQuota } from "@/usage/quotas";

// 用量上限的調整（T30）：每次都重新讀取登入狀態並經權限模組檢查（setQuota 內 assertAdmin）。

export async function setQuotaAction(scope: string, value: string | null): Promise<{ error?: string; message?: string }> {
  try {
    if (!QUOTA_SCOPES.includes(scope as QuotaScope)) return { error: "沒有這個上限項目" };
    const trimmed = value?.trim() ?? null;
    const limit = trimmed === null ? null : /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
    await setQuota(getDb(), await getActor(), scope as QuotaScope, limit);
    refresh();
    return { message: limit === null ? "已改回預設值" : "已儲存，下一次檢查就生效" };
  } catch (error) {
    if (error instanceof PermissionError || error instanceof QuotaInputError) return { error: error.message };
    throw error;
  }
}
