"use server";

import { z } from "zod";

import { getDb } from "@/db/client";
import { sensitiveFields } from "@/db/json-types";
import { createShareLink, removeShareLink, TripRuleError, updateShareLink } from "@/trip/core";

import { authorize, run } from "../../action-utils";

// 分享連結（T19）的管理。權限：trip.manageShare（只有擁有者）；修改一律經 src/trip/core.ts。

const uuid = z.uuid();
const reveal = z.array(z.enum(sensitiveFields)).max(sensitiveFields.length);

function linkIdOf(value: string) {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new TripRuleError("找不到這個分享連結");
  return parsed.data;
}

function revealOf(value: unknown) {
  const parsed = reveal.safeParse(value);
  if (!parsed.success) throw new TripRuleError("開放的欄位不正確");
  return parsed.data;
}

/** 建立分享連結。成功時回傳網址代號，畫面顯示完整網址；密碼不再顯示第二次。 */
export async function createShareLinkAction(
  tripId: string,
  input: { label: string; password: string; revealFields: string[] },
): Promise<{ error?: string; slug?: string }> {
  let slug: string | undefined;
  const result = await run(async () => {
    await authorize(tripId, "trip.manageShare");
    const created = await createShareLink(getDb(), tripId, {
      label: String(input.label ?? ""),
      password: String(input.password ?? ""),
      revealFields: revealOf(input.revealFields),
    });
    slug = created.slug;
  });
  return result.error ? { error: result.error } : { slug };
}

export async function setShareLinkEnabledAction(tripId: string, linkId: string, enabled: boolean) {
  return run(async () => {
    await authorize(tripId, "trip.manageShare");
    await updateShareLink(getDb(), tripId, linkIdOf(linkId), { enabled: enabled === true });
    return enabled ? "已重新啟用" : "已停用，拿到連結的人再也看不到";
  });
}

export async function setShareLinkRevealAction(tripId: string, linkId: string, revealFields: string[]) {
  return run(async () => {
    await authorize(tripId, "trip.manageShare");
    await updateShareLink(getDb(), tripId, linkIdOf(linkId), { revealFields: revealOf(revealFields) });
  });
}

export async function removeShareLinkAction(tripId: string, linkId: string) {
  return run(async () => {
    await authorize(tripId, "trip.manageShare");
    await removeShareLink(getDb(), tripId, linkIdOf(linkId));
  });
}

