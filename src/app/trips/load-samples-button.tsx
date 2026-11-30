"use client";

import { useActionState } from "react";

import { type ActionResult, loadSamplesAction } from "./actions";

export function LoadSamplesButton() {
  const [state, action, pending] = useActionState<ActionResult>(loadSamplesAction, {});
  return (
    <form action={action} className="flex flex-col gap-1 border-t border-line pt-5">
      <button type="submit" disabled={pending} className="self-start text-sm text-muted underline underline-offset-4 hover:text-ink disabled:opacity-50">
        {pending ? "載入中…" : "加入範例行程（廣島、曼谷）"}
      </button>
      {state.message && <p className="text-sm text-ok">{state.message}</p>}
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
    </form>
  );
}
