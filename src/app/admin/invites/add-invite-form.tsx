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
          className="field min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={pending}
          className="btn-primary"
        >
          加入
        </button>
      </div>
      {state.message && <p className="text-sm text-ok">{state.message}</p>}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
