import { headers } from "next/headers";

import { getAuth, isAuthConfigured } from "./auth";
import type { Actor } from "./permissions";

/** 讀取目前請求的使用者，轉成權限模組使用的 Actor。頁面上要放在 Suspense 內呼叫。 */
export async function getActor(): Promise<Actor> {
  const session = await readSession();
  if (!session) return { kind: "anonymous" };
  return { kind: "user", userId: session.user.id, isAdmin: session.user.isAdmin === true };
}

/** 頁面顯示用：只回傳必要的欄位，不把整個工作階段交給畫面。 */
export async function getCurrentUser() {
  const session = await readSession();
  if (!session) return null;
  return { name: session.user.name, email: session.user.email, isAdmin: session.user.isAdmin === true };
}

async function readSession() {
  // 先讀請求標頭，讓這段在請求時才執行（建置階段沒有金鑰與資料庫）。
  const requestHeaders = await headers();
  if (!isAuthConfigured()) return null;
  return getAuth().api.getSession({ headers: requestHeaders });
}
