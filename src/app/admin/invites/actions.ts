"use server";

import { refresh } from "next/cache";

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
