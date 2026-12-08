"use client";

import { useState, useTransition } from "react";

import { generateDraftAction } from "../actions";

// 準備好了：依條件、已確定的安排與提問的回答，請 AI 擬第一版草案。
export function GenerateButton({ draftId, waiting }: { draftId: string; waiting: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2 rounded-3xl border-2 border-brand/60 bg-brand/10 p-5">
      {waiting > 0 && <p className="text-xs">還有 {waiting} 筆待核對的安排，這次不會用到；要用的話請先核對。</p>}
      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={pending}
        className="btn-primary py-3 text-base"
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await generateDraftAction(draftId);
            if (result.error) setError(result.error);
          })
        }
      >
        {pending ? "AI 正在擬草案，約需一分鐘…" : "請 AI 擬草案"}
      </button>
      <p className="text-xs text-muted">已確定的安排與提問的回答都會交給 AI；之後還可以再加安排、請 AI 重排。</p>
    </div>
  );
}
