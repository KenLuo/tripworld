"use client";

import { useActionState } from "react";

import { addInviteAction, type InviteFormState } from "./actions";

export function AddInviteForm() {
  const [state, action, pending] = useActionState<InviteFormState, FormData>(addInviteAction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="email" className="text-sm">
        新增信箱（Google 帳號）
      </label>
      <div className="flex gap-2">
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="off"
          className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-white disabled:opacity-50 dark:bg-white dark:text-neutral-900"
        >
          加入
        </button>
      </div>
      {state.message && <p className="text-sm text-green-700 dark:text-green-400">{state.message}</p>}
      {state.error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
