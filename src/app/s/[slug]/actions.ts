"use server";

import { cookies } from "next/headers";
import { z } from "zod";

import { GUEST_COOKIE, GUEST_COOKIE_DAYS, MAX_PASSWORD, unlockShareLink } from "@/auth/share";
import { getDb } from "@/db/client";

// 訪客輸入分享密碼（T19）。驗證與嘗試次數都在伺服器端（src/auth/share.ts）。

const SLUG = /^[A-Za-z0-9_-]{16,64}$/;
const input = z.object({ slug: z.string().regex(SLUG), password: z.string().max(MAX_PASSWORD * 4) });

export async function unlockShareAction(slug: string, password: string): Promise<{ error?: string }> {
  const parsed = input.safeParse({ slug, password });
  if (!parsed.success) return { error: "這個分享連結不存在或已停用" };
  const result = await unlockShareLink(getDb(), parsed.data.slug, parsed.data.password);
  if (!result.ok) {
    if (result.reason === "unavailable") return { error: "這個分享連結不存在或已停用" };
    if (result.reason === "locked") {
      const time = result.until.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Taipei" });
      return { error: `密碼輸錯太多次，暫停到 ${time}（台灣時間）後再試` };
    }
    return { error: `密碼不正確，還可以再試 ${result.remaining} 次` };
  }
  (await cookies()).set(GUEST_COOKIE, result.token, {
    path: `/s/${parsed.data.slug}`,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: GUEST_COOKIE_DAYS * 86_400,
  });
  return {};
}
