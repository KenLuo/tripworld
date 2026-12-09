import { eq } from "drizzle-orm";

import { assertAdmin, type Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { quotas, quotaScope } from "@/db/schema";

// 各項用量上限（里程碑三 T30）：一律由 quota 表讀取，沒有設定的用這裡的預設值。
// 管理者在 /admin/usage 調整，調整後下一次檢查就生效（不快取）。

export type QuotaScope = (typeof quotaScope.enumValues)[number];

export const QUOTA_DEFAULTS: Record<QuotaScope, number> = {
  user_daily_ai: 50,
  // 網路搜尋每次約 0.01 美元（docs/vendors.md）；景點卡每張最多 8 次，26 天約 100 個地點。
  trip_search: 1000,
  trip_places: 300,
  trip_images: 80,
  trip_storage: 2048,
  trip_daily_weather: 20,
};

export const QUOTA_INFO: Record<QuotaScope, { label: string; unit: string; max: number }> = {
  user_daily_ai: { label: "每人每天 AI 次數", unit: "次", max: 1000 },
  trip_search: { label: "每趟網路搜尋次數", unit: "次", max: 20000 },
  trip_places: { label: "每趟地點查詢次數", unit: "次", max: 10000 },
  trip_images: { label: "每趟示意圖張數", unit: "張", max: 1000 },
  trip_storage: { label: "每趟照片容量", unit: "MB", max: 10240 },
  trip_daily_weather: { label: "每趟每天天氣查詢次數", unit: "次", max: 500 },
};

export const QUOTA_SCOPES = quotaScope.enumValues as readonly QuotaScope[];

export async function quotaLimit(db: Db, scope: QuotaScope) {
  const [row] = await db.select({ limit: quotas.limit }).from(quotas).where(eq(quotas.scope, scope));
  return row?.limit ?? QUOTA_DEFAULTS[scope];
}

/** 所有上限：目前的數值與是否沿用預設值。 */
export async function listQuotas(db: Db) {
  const rows = await db.select().from(quotas);
  return QUOTA_SCOPES.map((scope) => {
    const row = rows.find((r) => r.scope === scope);
    return { scope, ...QUOTA_INFO[scope], limit: row?.limit ?? QUOTA_DEFAULTS[scope], isDefault: !row, defaultLimit: QUOTA_DEFAULTS[scope] };
  });
}

export class QuotaInputError extends Error {}

/** 管理者調整上限；傳 null 改回預設值。 */
export async function setQuota(db: Db, actor: Actor, scope: QuotaScope, limit: number | null) {
  assertAdmin(actor);
  if (!QUOTA_SCOPES.includes(scope)) throw new QuotaInputError("沒有這個上限項目");
  if (limit === null) {
    await db.delete(quotas).where(eq(quotas.scope, scope));
    return;
  }
  const { max, unit } = QUOTA_INFO[scope];
  if (!Number.isInteger(limit) || limit < 0 || limit > max) throw new QuotaInputError(`請填 0 到 ${max} 的整數（${unit}）`);
  await db.insert(quotas).values({ scope, limit }).onConflictDoUpdate({ target: quotas.scope, set: { limit } });
}
