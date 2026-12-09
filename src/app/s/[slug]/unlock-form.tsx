"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { unlockShareAction } from "./actions";

export function UnlockForm({ slug }: { slug: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      aria-label="查看分享的行程"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await unlockShareAction(slug, password);
          if (result.error) {
            setError(result.error);
            setPassword("");
            return;
          }
          router.refresh();
        });
      }}
    >
      <input
        className="field"
        type="password"
        autoComplete="current-password"
        placeholder="密碼"
        aria-label="分享密碼"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoFocus
      />
      <button type="submit" className="btn-primary" disabled={pending || !password}>
        {pending ? "確認中…" : "查看行程"}
      </button>
      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
