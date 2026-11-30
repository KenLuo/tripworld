"use client";

import { useState } from "react";

import { authClient } from "@/auth/client";

export function SignInButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setError(null);
          try {
            const result = await authClient.signIn.social({
              provider: "google",
              callbackURL: "/",
              errorCallbackURL: "/login",
            });
            // 成功時瀏覽器會轉往 Google；回到這裡表示請求被拒絕。
            if (result.error) {
              const status = result.error.status ? `（${result.error.status}）` : "";
              setError(`無法開始登入${status}：${result.error.message ?? "伺服器沒有回應原因"}`);
              setPending(false);
            }
          } catch {
            setError("無法連上伺服器，請稍後再試");
            setPending(false);
          }
        }}
        className="btn-primary py-3"
      >
        {pending ? "前往 Google…" : "使用 Google 登入"}
      </button>
      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}
