"use client";

import { useState, useTransition } from "react";

import type { UsageReport } from "@/usage/report";

import { setQuotaAction } from "./actions";

export function QuotaRow({ quota }: { quota: UsageReport["quotas"][number] }) {
  const [value, setValue] = useState(String(quota.limit));
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>({});
  const [pending, start] = useTransition();
  const save = (next: string | null) =>
    start(async () => {
      const result = await setQuotaAction(quota.scope, next);
      setFeedback(result);
      if (next === null && !result.error) setValue(String(quota.defaultLimit));
    });
  return (
    <li className="flex flex-col gap-1 py-3" data-testid="quota-row">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(value);
        }}
      >
        <label htmlFor={`quota-${quota.scope}`} className="min-w-44 flex-1">
          {quota.label}
          <span className="ml-2 text-xs text-muted">{quota.isDefault ? "預設值" : `預設 ${quota.defaultLimit}`}</span>
        </label>
        <input
          id={`quota-${quota.scope}`}
          inputMode="numeric"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="field w-28 text-right tabular-nums"
        />
        <span className="w-8 text-sm text-muted">{quota.unit}</span>
        <button type="submit" disabled={pending} className="btn-primary">
          儲存
        </button>
        {!quota.isDefault && (
          <button type="button" disabled={pending} onClick={() => save(null)} className="btn-ghost">
            改回預設
          </button>
        )}
      </form>
      {feedback.error && (
        <p role="alert" className="text-sm text-danger">
          {feedback.error}
        </p>
      )}
      {feedback.message && <p className="text-sm text-muted">{feedback.message}</p>}
    </li>
  );
}
