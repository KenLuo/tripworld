import { NOT_INVITED_CODE, NOT_INVITED_MESSAGE } from "@/auth/auth";

// 登入失敗時，Better Auth 轉回 `/login?error=<代碼>`。依代碼顯示可以照著做的說明。

/** 登入流程中途斷掉：逾時、換了網址，或預覽網址經正式網站代轉時兩邊設定不一致。 */
const FLOW_BROKEN = new Set([
  "state_mismatch",
  "state_security_mismatch",
  "state_invalid",
  "state_not_found",
  "please_restart_the_process",
  "payload_expired",
  "invalid_profile",
  "invalid_payload",
  "missing_profile",
]);

export function loginErrorMessage(code: string): string {
  if (code === NOT_INVITED_CODE) return NOT_INVITED_MESSAGE;
  if (code === "access_denied") return "已取消 Google 登入。";
  if (FLOW_BROKEN.has(code)) return "登入流程沒有完成（可能逾時或中途換了網址），請再登入一次。";
  return "登入失敗。這個 Google 帳號可能不在邀請名單內，請聯絡行程擁有者。";
}
