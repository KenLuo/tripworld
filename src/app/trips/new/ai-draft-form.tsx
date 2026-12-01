"use client";

import { useState, useTransition } from "react";

import { startDraftAction } from "../drafts/actions";

// 建立行程的第一步：給 AI 條件，請它擬一份草案（旅遊期間、城市與晚數、推薦景點）。
export function AiDraftForm() {
  const [destination, setDestination] = useState("");
  const [mode, setMode] = useState<"flexible" | "fixed">("flexible");
  const [startDate, setStartDate] = useState("");
  const [nights, setNights] = useState(9);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [nightsMin, setNightsMin] = useState(7);
  const [nightsMax, setNightsMax] = useState(12);
  const [travelers, setTravelers] = useState("");
  const [preferences, setPreferences] = useState("");
  const [useWishes, setUseWishes] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-6 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await startDraftAction({
            destination,
            dates: mode === "fixed" ? { mode, startDate, nights } : { mode, from, to, nightsMin, nightsMax },
            travelers: travelers || undefined,
            preferences: preferences || undefined,
            useWishes,
          });
          if (result?.error) setError(result.error);
        });
      }}
    >
      <div>
        <h2 className="font-display text-2xl">請 AI 擬一份草案</h2>
        <p className="mt-1 text-sm text-muted">
          AI 會建議旅遊期間、城市與晚數，以及每個城市值得去的地方。你可以勾選、增減，或直接跟 AI 說要怎麼改，滿意了再建立行程。
        </p>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">想去哪裡</span>
        <input
          className="field text-lg"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          required
          placeholder="葡萄牙，或「里斯本、波多」"
          aria-label="想去哪裡"
        />
      </label>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm text-muted">日期</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="日期方式">
          {(
            [
              ["flexible", "還可以調整"],
              ["fixed", "已經確定"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => setMode(value)}
              className={`rounded-full px-3 py-1 text-sm ${mode === value ? "bg-brand text-brand-ink" : "border border-line bg-card"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === "fixed" ? (
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">出發日</span>
              <input className="field" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required aria-label="出發日" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">總晚數</span>
              <input className="field" type="number" min={1} max={90} value={nights} onChange={(e) => setNights(Number(e.target.value))} required aria-label="總晚數" />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">最早出發</span>
              <input className="field" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required aria-label="最早出發" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">最晚回到家</span>
              <input className="field" type="date" value={to} onChange={(e) => setTo(e.target.value)} required aria-label="最晚回到家" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">至少幾晚</span>
              <input className="field" type="number" min={1} max={90} value={nightsMin} onChange={(e) => setNightsMin(Number(e.target.value))} required aria-label="至少幾晚" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">最多幾晚</span>
              <input className="field" type="number" min={1} max={90} value={nightsMax} onChange={(e) => setNightsMax(Number(e.target.value))} required aria-label="最多幾晚" />
            </label>
          </div>
        )}
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">同行者（選填）</span>
        <input className="field" value={travelers} onChange={(e) => setTravelers(e.target.value)} placeholder="例如：夫妻兩人加一位 70 歲長輩" aria-label="同行者" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">興趣與限制（選填）</span>
        <textarea
          className="field min-h-20"
          value={preferences}
          onChange={(e) => setPreferences(e.target.value)}
          placeholder="例如：喜歡市場與老街、想看海、不想每天換飯店、不租車"
          aria-label="興趣與限制"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={useWishes} onChange={(e) => setUseWishes(e.target.checked)} />
        參考我的願望清單
      </label>

      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary py-3 text-base">
        {pending ? "AI 正在擬草案，約需一分鐘…" : "請 AI 擬草案"}
      </button>
    </form>
  );
}
