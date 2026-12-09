"use server";

import { refresh } from "next/cache";

import { createInviteLink, InviteLinkError, revokeInviteLink } from "@/auth/invite-links";
import { addInvite, InviteError, removeInvite } from "@/auth/invites";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";

export type InviteFormState = { message?: string; error?: string };

// 每個動作都重新讀取登入狀態並經權限模組檢查，不信任畫面傳來的身分。
export async function addInviteAction(_: InviteFormState, formData: FormData): Promise<InviteFormState> {
  try {
    const email = await addInvite(getDb(), await getActor(), String(formData.get("email") ?? ""));
    refresh();
    return { message: `已加入 ${email}` };
  } catch (error) {
    if (error instanceof InviteError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

export async function removeInviteAction(formData: FormData) {
  await removeInvite(getDb(), await getActor(), String(formData.get("email") ?? ""));
  refresh();
}

export type InviteLinkFormState = { token?: string; expiresAt?: string; error?: string };

/** 產生一次性邀請連結。代碼只在這次回應中出現，畫面組成完整網址給管理者複製。 */
export async function createInviteLinkAction(_: InviteLinkFormState, formData: FormData): Promise<InviteLinkFormState> {
  try {
    const { token, expiresAt } = await createInviteLink(getDb(), await getActor(), {
      label: String(formData.get("label") ?? ""),
      tripId: String(formData.get("tripId") ?? "") || null,
    });
    refresh();
    return { token, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    if (error instanceof InviteLinkError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

export async function revokeInviteLinkAction(formData: FormData) {
  await revokeInviteLink(getDb(), await getActor(), String(formData.get("id") ?? ""));
  refresh();
}
