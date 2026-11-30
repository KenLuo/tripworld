"use client";

import { useState } from "react";

import { authClient } from "@/auth/client";

export function SignInButton() {
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/login" });
      }}
      className="rounded-lg bg-neutral-900 px-4 py-3 text-white disabled:opacity-50 dark:bg-white dark:text-neutral-900"
    >
      {pending ? "前往 Google…" : "使用 Google 登入"}
    </button>
  );
}
