"use client";

import { useState } from "react";

import { authClient } from "@/auth/client";

import { clearOfflineData } from "../../_ui/service-worker";

export function JoinButton({ token, callbackURL }: { token: string; callbackURL: string }) {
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
          // 與登入頁相同：換人登入前清掉手機上存的行程頁面。
          await clearOfflineData().catch(() => undefined);
          try {
            const result = await authClient.signIn.social({
              provider: "google",
              callbackURL,
              errorCallbackURL: `/join/${token}`,
              // 伺服器確認連結可用後才收下，並放在瀏覽器改不了的 OAuth 狀態裡帶過 Google 的往返。
              additionalData: { inviteToken: token },
            });
            if (result.error) {
              setError(result.error.message ?? "無法開始登入");
              setPending(false);
            }
          } catch {
            setError("無法連上伺服器，請稍後再試");
            setPending(false);
          }
        }}
        className="btn-primary py-3"
      >
        {pending ? "前往 Google…" : "使用 Google 登入並加入"}
      </button>
      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}
