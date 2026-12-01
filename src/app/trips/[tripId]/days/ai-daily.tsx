"use client";

import { useState, useTransition } from "react";

import { requestDailyAction } from "../../ai-actions";

// 請 AI 排每日行程：只排這一天，或排整個城市段。已排好的項目會保留，結果是提案，看過再決定。
export function AiDailyPanel({
  tripId,
  dayId,
  segmentId,
  city,
  segmentDays,
}: {
  tripId: string;
  dayId: string;
  segmentId: string;
  city: string;
  segmentDays: number;
}) {
  const [open, setOpen] = useState(false);
  const [preferences, setPreferences] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [which, setWhich] = useState<"day" | "segment" | null>(null);

  const ask = (target: "day" | "segment") => {
    setError(null);
    setWhich(target);
    startTransition(async () => {
      const result = await requestDailyAction(tripId, target === "day" ? { dayId } : { segmentId }, preferences);
      if (result?.error) setError(result.error);
    });
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="self-start rounded-full border border-brand/40 bg-card px-4 py-2 text-sm text-brand hover:bg-brand/10">
        請 AI 排行程
      </button>
    );
  }
  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft" aria-label="請 AI 排行程">
      <div>
        <h3 className="font-semibold">請 AI 排行程</h3>
        <p className="text-xs text-muted">已經排好的項目會保留，也會把「未排入」裡適合的地方排進來。結果是提案，看過再決定要採用哪些；每次都會花費 token。</p>
      </div>
      <textarea
        className="field min-h-16 text-sm"
        value={preferences}
        onChange={(e) => setPreferences(e.target.value)}
        placeholder="偏好（可留空），例如：早上不要太早、想吃在地小館、這天想去海邊"
        aria-label="排行程的偏好"
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost text-sm">
          取消
        </button>
        <button type="button" disabled={pending} onClick={() => ask("day")} className="btn-ghost text-sm">
          {pending && which === "day" ? "AI 排行程中…" : "只排這一天"}
        </button>
        <button type="button" disabled={pending} onClick={() => ask("segment")} className="btn-primary text-sm">
          {pending && which === "segment" ? "AI 排行程中，約需一兩分鐘…" : `排${city}全部 ${segmentDays} 天`}
        </button>
      </div>
    </section>
  );
}
