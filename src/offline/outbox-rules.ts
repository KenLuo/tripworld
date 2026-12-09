// 待送佇列（T28）依伺服器回應決定下一步，不碰瀏覽器 API，方便測試。

export type SendOutcome =
  | { kind: "done" }
  /** 暫時的問題：保留在佇列，稍後整批再送（不跳過，保持順序）。 */
  | { kind: "retry"; blocked: "login" | "server" }
  /** 伺服器拒絕（規則、權限、格式）：標示原因，不再送。 */
  | { kind: "failed"; error: string };

export function classifyResponse(status: number, error?: string): SendOutcome {
  if (status >= 200 && status < 300) return { kind: "done" };
  if (status === 401) return { kind: "retry", blocked: "login" };
  // 逾時、太多請求、伺服器錯誤、照片儲存空間暫時未設定
  if (status === 408 || status === 429 || status >= 500) return { kind: "retry", blocked: "server" };
  return { kind: "failed", error: error || `伺服器拒絕了這筆記錄（${status}）` };
}

/** 暫停送出時給使用者看的說明。 */
export const BLOCKED_MESSAGES = {
  offline: "目前沒有網路，連上後會自動送出",
  login: "登入已過期，請重新登入後再送出",
  server: "伺服器暫時無法接收，稍後會自動再送",
} as const;
