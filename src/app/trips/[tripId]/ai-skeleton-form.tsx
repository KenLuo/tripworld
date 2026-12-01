"use client";

import { useState, useTransition } from "react";

import { NumberField } from "../../_ui/number-field";
import { requestSkeletonAction } from "../ai-actions";

// 請 AI 建議城市與天數。結果會成為「AI 提案」，看過差異再決定是否採用。
export function AiSkeletonForm({ tripId, totalNights, cities }: { tripId: string; totalNights: number; cities: string[] }) {
  const [nights, setNights] = useState(totalNights);
  const [cityText, setCityText] = useState(cities.join("、"));
  const [preferences, setPreferences] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await requestSkeletonAction(tripId, {
            totalNights: nights,
            cities: cityText.split(/[、,，\s]+/).filter(Boolean),
            preferences,
          });
          if (result?.error) setError(result.error);
        });
      }}
    >
      <h3 className="font-semibold">請 AI 建議城市與天數</h3>
      <p className="text-xs text-muted">AI 會提出分配、每段的建議天數與理由、城市間交通；不會直接改行程，看過再決定。</p>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted">總晚數</span>
        <NumberField
          min={1}
          max={90}
          className="field !w-20"
          value={nights}
          onValueChange={setNights}
          required
          aria-label="AI 提案的總晚數"
        />
      </label>
      <input
        className="field text-sm"
        value={cityText}
        onChange={(e) => setCityText(e.target.value)}
        placeholder="想去的城市，以頓號分隔（可留空）"
        aria-label="想去的城市"
      />
      <textarea
        className="field min-h-16 text-sm"
        value={preferences}
        onChange={(e) => setPreferences(e.target.value)}
        placeholder="偏好，例如：不想每天換飯店、想看海、有長輩同行"
        aria-label="偏好"
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary text-sm">
        {pending ? "AI 規劃中，約需半分鐘…" : "請 AI 提案"}
      </button>
    </form>
  );
}
