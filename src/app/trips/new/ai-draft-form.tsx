"use client";

import { useState, useTransition } from "react";

import { AirportSelect } from "../../_ui/airport-select";
import { NumberField } from "../../_ui/number-field";
import { startDraftAction } from "../drafts/actions";

// 建立行程的第一步：給 AI 條件，請它擬一份草案（往返日期、城市與晚數、推薦景點）。
// 日期以「從出發地出發」到「回到出發地」為準；長途航班的跨日由 AI 依航程判斷。
export function AiDraftForm({ defaultAirport }: { defaultAirport: string }) {
  const [destination, setDestination] = useState("");
  const [origin, setOrigin] = useState(defaultAirport);
  const [mode, setMode] = useState<"flexible" | "fixed">("flexible");
  const [departDate, setDepartDate] = useState("");
  const [homeDate, setHomeDate] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [daysMin, setDaysMin] = useState(9);
  const [daysMax, setDaysMax] = useState(14);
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
            originAirport: origin,
            dates: mode === "fixed" ? { mode, departDate, homeDate } : { mode, from, to, daysMin, daysMax },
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
          先給條件；下一步可以填已經訂好的機票、住宿、門票（或匯入確認信），也可以讓 AI 先問你幾個問題，再請 AI 擬草案。AI 會建議往返日期、城市與晚數，以及每個城市值得去的地方；你可以勾選、增減，或直接跟 AI 說要怎麼改。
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

      <div className="sm:max-w-md">
        <AirportSelect value={origin} onChange={setOrigin} />
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm text-muted">日期（從出發地出發，到回到出發地）</legend>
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
              <input className="field" type="date" value={departDate} onChange={(e) => setDepartDate(e.target.value)} required aria-label="出發日" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">回到家的日期</span>
              <input className="field" type="date" value={homeDate} onChange={(e) => setHomeDate(e.target.value)} required aria-label="回到家的日期" />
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
              <span className="text-xs text-muted">至少幾天</span>
              <NumberField className="field" min={2} max={120} value={daysMin} onValueChange={setDaysMin} required aria-label="至少幾天" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">最多幾天</span>
              <NumberField className="field" min={2} max={120} value={daysMax} onValueChange={setDaysMax} required aria-label="最多幾天" />
            </label>
          </div>
        )}
        <p className="text-xs text-muted">天數從出發當天算到回到家當天。去程或回程要跨日時，AI 會算進去。</p>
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
        {pending ? "建立中…" : "下一步：已確定的安排與提問"}
      </button>
    </form>
  );
}
