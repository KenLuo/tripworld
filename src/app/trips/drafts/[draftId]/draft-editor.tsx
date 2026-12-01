"use client";

import { useRef, useState, useTransition } from "react";

import type { DraftContent } from "@/ai/draft-model";

import { MinusIcon, PlusIcon } from "../../../_ui/icons";
import { seasonClass, seasonName, seasonOf } from "../../../_ui/season";
import { segmentDates, shortDate, TRANSIT_MODE_LABELS } from "../../format";
import { createTripFromDraftAction, editDraftAction, reviseDraftAction, revertDraftAction } from "../actions";

type City = DraftContent["cities"][number];
type Version = { version: number; instruction: string | null; createdAt: string };

const IDEAS = ["少一個城市，步調再慢一點", "加一個海邊的地方", "多推薦在地市場與小吃", "改成十天就好"];

// 草案編輯：卡片式呈現，自己的修改自動儲存；跟 AI 說要怎麼改會產生新版本，可以回到先前的版本。
export function DraftEditor({ draftId, initial, versions }: { draftId: string; initial: DraftContent; versions: Version[] }) {
  const [content, setContent] = useState(initial);
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"" | "saving" | "saved">("");
  const [aiPending, startAi] = useTransition();
  const [createPending, startCreate] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const nights = content.cities.map((c) => c.nights);
  const total = nights.reduce((a, n) => a + n, 0);
  const dates = segmentDates(content.period.startDate, nights);
  const selected = content.cities.reduce((a, c) => a + c.sights.filter((s) => s.selected).length, 0);
  const busy = aiPending || createPending;

  /** 更新畫面並稍後自動儲存。 */
  const commit = (next: DraftContent) => {
    const withTotal = { ...next, period: { ...next.period, nights: next.cities.reduce((a, c) => a + c.nights, 0) } };
    setContent(withTotal);
    setSaveState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const result = await editDraftAction(draftId, withTotal);
      if (result.error) {
        setError(result.error);
        setSaveState("");
      } else setSaveState("saved");
    }, 600);
  };
  const updateCity = (index: number, patch: Partial<City>) =>
    commit({ ...content, cities: content.cities.map((c, i) => (i === index ? { ...c, ...patch } : c)) });

  const flushSave = async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      await editDraftAction(draftId, content);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex flex-col gap-5">
        <section className="rounded-3xl border border-line bg-card p-5 shadow-soft sm:p-7" aria-label="旅遊期間">
          <input
            className="w-full bg-transparent font-display text-2xl outline-none sm:text-3xl"
            value={content.title}
            onChange={(e) => commit({ ...content, title: e.target.value })}
            aria-label="行程名稱"
          />
          <p className="mt-2 text-muted">{content.summary}</p>
          <div className="mt-5 flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">出發日</span>
              <input
                className="field"
                type="date"
                value={content.period.startDate}
                onChange={(e) => e.target.value && commit({ ...content, period: { ...content.period, startDate: e.target.value } })}
                aria-label="草案出發日"
              />
            </label>
            <p className="pb-2 text-sm" data-testid="draft-period">
              共 {total} 晚・{shortDate(content.period.startDate)} 出發，{shortDate(dates[dates.length - 1]?.checkOut ?? content.period.startDate)} 回程
            </p>
          </div>
          {content.period.reason && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm text-muted">{content.period.reason}</p>}
        </section>

        <ol className="flex flex-col gap-5">
          {content.cities.map((city, index) => {
            const season = seasonOf(dates[index].checkIn);
            return (
              <li key={index} className={`${seasonClass(season)} rounded-3xl border border-line bg-card shadow-soft`}>
                <section aria-label={city.city || `第 ${index + 1} 個城市`} className="flex flex-col gap-4 p-5 sm:p-7">
                  {index > 0 && city.arrival && (
                    <p className="text-xs text-muted">
                      從上一站：{TRANSIT_MODE_LABELS[city.arrival.mode]}
                      {city.arrival.note && `・${city.arrival.note}`}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-season-soft text-sm text-season-deep">{index + 1}</span>
                    <input
                      className="min-w-0 flex-1 bg-transparent font-display text-xl outline-none"
                      value={city.city}
                      onChange={(e) => updateCity(index, { city: e.target.value })}
                      aria-label={`第 ${index + 1} 個城市名稱`}
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-line hover:bg-paper disabled:opacity-40"
                        disabled={city.nights <= 1}
                        onClick={() => updateCity(index, { nights: city.nights - 1 })}
                        aria-label={`${city.city} 少一晚`}
                      >
                        <MinusIcon size={14} />
                      </button>
                      <span className="w-12 text-center text-sm" data-testid="city-nights">
                        {city.nights} 晚
                      </span>
                      <button
                        type="button"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-line hover:bg-paper"
                        onClick={() => updateCity(index, { nights: city.nights + 1 })}
                        aria-label={`${city.city} 多一晚`}
                      >
                        <PlusIcon size={14} />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-season-deep">
                    {shortDate(dates[index].checkIn)} – {shortDate(dates[index].checkOut)}・{seasonName(season)}
                  </p>
                  {city.reason && <p className="text-sm text-muted">{city.reason}</p>}

                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {city.sights.map((sight, s) => (
                      <li key={s}>
                        <label
                          className={`flex h-full cursor-pointer gap-3 rounded-2xl border p-3 text-sm ${sight.selected ? "border-season-accent bg-season-bg" : "border-line opacity-70"}`}
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={sight.selected}
                            onChange={(e) =>
                              updateCity(index, {
                                sights: city.sights.map((o, k) => (k === s ? { ...o, selected: e.target.checked } : o)),
                              })
                            }
                            aria-label={`想去 ${sight.name}`}
                          />
                          <span className="min-w-0">
                            <span className="block font-medium">
                              {sight.name}
                              {sight.addedBy === "user" && <span className="ml-1.5 text-xs text-muted">自己加的</span>}
                            </span>
                            {sight.why && <span className="text-muted">{sight.why}</span>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <AddSight
                    city={city.city}
                    onAdd={(name) =>
                      updateCity(index, { sights: [...city.sights, { name, why: "", selected: true, addedBy: "user" }] })
                    }
                  />
                  {content.cities.length > 1 && (
                    <button
                      type="button"
                      className="self-end text-xs text-muted hover:text-danger"
                      onClick={() => commit({ ...content, cities: content.cities.filter((_, i) => i !== index) })}
                    >
                      不去{city.city}
                    </button>
                  )}
                </section>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          className="btn-ghost flex items-center gap-1.5 self-start text-sm"
          onClick={() =>
            commit({
              ...content,
              cities: [...content.cities, { city: "新的城市", nights: 2, reason: "", arrival: null, sights: [] }],
            })
          }
        >
          <PlusIcon size={16} /> 加一個城市
        </button>
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start" aria-label="草案操作">
        <form
          className="flex flex-col gap-3 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            startAi(async () => {
              await flushSave();
              const result = await reviseDraftAction(draftId, instruction);
              if (result.error) setError(result.error);
              else if (result.content) {
                setContent(result.content);
                setInstruction("");
              }
            });
          }}
        >
          <h2 className="font-semibold">跟 AI 說要怎麼改</h2>
          <textarea
            className="field min-h-24 text-sm"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="例如：波多多住一晚，里斯本少一晚；加一站海邊小鎮"
            aria-label="想怎麼改"
            required
          />
          <div className="flex flex-wrap gap-1.5">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" className="rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:text-ink" onClick={() => setInstruction(idea)}>
                {idea}
              </button>
            ))}
          </div>
          <button type="submit" disabled={busy} className="btn-ghost text-sm">
            {aiPending ? "AI 修改中，約需一分鐘…" : "請 AI 修改"}
          </button>
          <p className="text-xs text-muted">你取消勾選的地方 AI 不會再推薦回來，自己加的地方會保留。</p>
        </form>

        {versions.length > 1 && (
          <section className="rounded-3xl border border-line bg-card p-5" aria-label="版本">
            <h2 className="mb-2 text-sm font-semibold">AI 版本</h2>
            <ol className="flex flex-col gap-2 text-sm">
              {versions.map((v) => (
                <li key={v.version} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-muted">
                    第 {v.version} 版：{v.instruction ?? "第一份草案"}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    className="shrink-0 text-xs underline underline-offset-4 hover:text-brand"
                    onClick={() =>
                      startAi(async () => {
                        if (timer.current) clearTimeout(timer.current);
                        timer.current = null;
                        const result = await revertDraftAction(draftId, v.version);
                        if (result.error) setError(result.error);
                        else if (result.content) setContent(result.content);
                      })
                    }
                  >
                    回到這版
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}

        <div className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-5">
          <p className="text-sm text-muted">
            {content.cities.length} 個城市、共 {total} 晚；勾選的 {selected} 個地方會放進「未排入」，之後再排進每一天。
          </p>
          {error && (
            <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            className="btn-primary py-3 text-base"
            onClick={() => {
              setError(null);
              startCreate(async () => {
                await flushSave();
                const result = await createTripFromDraftAction(draftId);
                if (result?.error) setError(result.error);
              });
            }}
          >
            {createPending ? "建立中…" : "用這個草案建立行程"}
          </button>
          <p className="text-xs text-muted" aria-live="polite">
            {saveState === "saving" ? "儲存中…" : saveState === "saved" ? "已自動儲存" : ""}
          </p>
        </div>
      </aside>
    </div>
  );
}

function AddSight({ city, onAdd }: { city: string; onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="flex gap-2">
      <input
        className="field min-w-0 flex-1 text-sm"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) {
            e.preventDefault();
            onAdd(name.trim());
            setName("");
          }
        }}
        placeholder="自己加一個想去的地方"
        aria-label={`在${city}加一個地方`}
      />
      <button
        type="button"
        className="btn-ghost text-sm"
        disabled={!name.trim()}
        onClick={() => {
          onAdd(name.trim());
          setName("");
        }}
      >
        加入
      </button>
    </div>
  );
}
