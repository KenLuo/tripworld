"use client";

import { useActionState } from "react";

import { type ActionResult, loadSamplesAction } from "./actions";

export function LoadSamplesButton() {
  const [state, action, pending] = useActionState<ActionResult>(loadSamplesAction, {});
  return (
    <form action={action} className="flex flex-col gap-1 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <button type="submit" disabled={pending} className="self-start text-sm underline disabled:opacity-50">
        {pending ? "載入中…" : "加入範例行程（廣島、曼谷）"}
      </button>
      {state.message && <p className="text-sm text-green-700 dark:text-green-400">{state.message}</p>}
      {state.error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{state.error}</p>}
    </form>
  );
}
