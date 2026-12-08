"use client";

import { type ReactNode, useRef, useState, useTransition } from "react";

import { draftDates } from "@/ai/draft-dates";
import type { DraftContent } from "@/ai/draft-model";
import type { UsageTotals } from "@/ai/usage-types";

import { MinusIcon, PlusIcon } from "../../../_ui/icons";
import { seasonClass, seasonName, seasonOf } from "../../../_ui/season";
import { OffsetSelect } from "../../../_ui/airport-select";
import { segmentDates, shortDate, TRANSIT_MODE_LABELS, usageText } from "../../format";
import { createTripFromDraftAction, editDraftAction, reviseDraftAction, revertDraftAction } from "../actions";

type City = DraftContent["cities"][number];
type Version = { version: number; instruction: string | null; createdAt: string; usage: UsageTotals | null };

/** 「依已確定的安排重排」送給 AI 的指示。 */
export const REPLAN_INSTRUCTION = "依最新的已確定安排（機票、住宿、門票、交通票）調整日期、城市與晚數，並更新每筆安排的銜接方式；其餘盡量維持不變。";

const IDEAS = ["少一個城市，步調再慢一點", "加一個海邊的地方", "多推薦在地市場與小吃", "改成十天就好"];

// 草案編輯：卡片式呈現，自己的修改自動儲存；跟 AI 說要怎麼改會產生新版本，可以回到先前的版本。
export function DraftEditor({
  draftId,
  initial,
  versions,
  origin,
  usage,
  arrangementsPanel,
  hasArrangements,
}: {
  draftId: string;
  initial: DraftContent;
  versions: Version[];
  origin: string;
  usage: UsageTotals;
  /** 已確定的安排（伺服器端組好的面板）。 */
  arrangementsPanel?: ReactNode;
  hasArrangements?: boolean;
}) {
  const [content, setContent] = useState(initial);
  const [notice, setNotice] = useState<string | null>(null);
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"" | "saving" | "saved">("");
  const [aiPending, startAi] = useTransition();
  const [createPending, startCreate] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const nights = content.cities.map((c) => c.nights);
  const total = nights.reduce((a, n) => a + n, 0);
  const dates = segmentDates(content.period.startDate, nights);
  const travel = draftDates({ ...content.period, nights: total });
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
  const revise = (text: string) => {
    setError(null);
    setNotice(null);
    startAi(async () => {
      await flushSave();
      const result = await reviseDraftAction(draftId, text);
      if (result.error) setError(result.error);
      else if (result.content) {
        setContent(result.content);
        setInstruction("");
        setNotice(result.usage ? `AI 已修改：這次用了 ${usageText(result.usage)}` : "AI 已修改");
      }
    });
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
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_120px_120px]">
            <label className="col-span-2 flex flex-col gap-1 sm:col-span-1">
              <span className="text-xs text-muted">從{origin}出發</span>
              <input
                className="field"
                type="date"
                value={travel.departDate}
                onChange={(e) =>
                  e.target.value &&
                  commit({ ...content, period: { ...content.period, startDate: shiftDate(e.target.value, content.period.arriveOffset) } })
                }
                aria-label="草案出發日"
              />
            </label>
            <OffsetSelect
              value={content.period.arriveOffset}
              onChange={(days) =>
                commit({ ...content, period: { ...content.period, arriveOffset: days, startDate: shiftDate(travel.departDate, days) } })
              }
              label="抵達目的地"
            />
            <OffsetSelect
              value={content.period.homeOffset}
              onChange={(days) => commit({ ...content, period: { ...content.period, homeOffset: days } })}
              label="回程回到家"
            />
          </div>
          <ol className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4" data-testid="draft-travel">
            {[
              ["出發", travel.departDate],
              ["抵達", travel.arriveDate],
              ["搭回程", travel.returnDate],
              ["回到家", travel.homeDate],
            ].map(([label, date]) => (
              <li key={label} className="rounded-2xl bg-paper px-3 py-2">
                <span className="block text-xs text-muted">{label}</span>
                {shortDate(date)}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm" data-testid="draft-period">
            在當地共 {total} 晚・從出發到回到家共 {daysBetween(travel.departDate, travel.homeDate) + 1} 天
          </p>
          {(content.period.outboundNote || content.period.returnNote) && (
            <ul className="mt-2 flex flex-col gap-1 text-xs text-muted">
              {content.period.outboundNote && <li>去程：{content.period.outboundNote}</li>}
              {content.period.returnNote && <li>回程：{content.period.returnNote}</li>}
            </ul>
          )}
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
                    <span className="flex min-w-0 flex-1 flex-col">
                      <input
                        className="min-w-0 bg-transparent font-display text-xl outline-none"
                        value={city.city}
                        onChange={(e) => updateCity(index, { city: e.target.value })}
                        aria-label={`第 ${index + 1} 個城市名稱`}
                      />
                      <span className="flex min-w-0 gap-1 text-sm text-muted" data-testid="city-other-names">
                        <input
                          className="w-1/2 min-w-0 bg-transparent outline-none placeholder:text-muted/60"
                          value={city.localName}
                          onChange={(e) => updateCity(index, { localName: e.target.value })}
                          placeholder="當地名稱"
                          aria-label={`第 ${index + 1} 個城市的當地名稱`}
                        />
                        <input
                          className="w-1/2 min-w-0 bg-transparent outline-none placeholder:text-muted/60"
                          value={city.englishName}
                          onChange={(e) => updateCity(index, { englishName: e.target.value })}
                          placeholder="English"
                          aria-label={`第 ${index + 1} 個城市的英文名稱`}
                        />
                      </span>
                    </span>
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
              cities: [...content.cities, { city: "新的城市", localName: "", englishName: "", nights: 2, reason: "", arrival: null, sights: [] }],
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
            revise(instruction);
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
          {notice && (
            <p className="rounded-2xl bg-paper p-2 text-xs" role="status" data-testid="ai-usage-notice">
              {notice}
            </p>
          )}
          <p className="text-xs text-muted">你取消勾選的地方 AI 不會再推薦回來，自己加的地方會保留。每次請 AI 修改都會花費 token。</p>
          {hasArrangements && (
            <button type="button" disabled={busy} className="btn-ghost text-sm" onClick={() => revise(REPLAN_INSTRUCTION)}>
              依已確定的安排重排
            </button>
          )}
        </form>

        {arrangementsPanel}

        {versions.length > 0 && (
          <section className="rounded-3xl border border-line bg-card p-5" aria-label="版本">
            <h2 className="mb-2 text-sm font-semibold">AI 版本</h2>
            <ol className="flex flex-col gap-2 text-sm">
              {versions.map((v) => (
                <li key={v.version} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-muted">
                    第 {v.version} 版：{v.instruction ?? "第一份草案"}
                    {v.usage && (
                      <span className="block text-xs" data-testid="version-usage">
                        {usageText(v.usage)}
                      </span>
                    )}
                  </span>
                  {versions.length > 1 && (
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
                  )}
                </li>
              ))}
            </ol>
            <p className="mt-3 border-t border-line pt-2 text-xs text-muted" data-testid="draft-usage-total">
              這份草案的 AI 用量：{usage.calls} 次・{usageText(usage)}
            </p>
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

function shiftDate(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
