"use client";

import { useState, useTransition } from "react";

import type { InterviewRound } from "@/ai/interview";

import { answerQuestionAction, nextQuestionAction } from "../actions";

// 擬草案前的提問：每輪一題，選項可以多選，也可以自己寫或跳過。每十輪問一次要不要再問十輪。

const BATCH = 10;

export function InterviewPanel({ draftId, initial }: { draftId: string; initial: InterviewRound[] }) {
  const answeredInitial = initial.filter((r) => r.answer);
  const pendingInitial = initial.length && !initial[initial.length - 1].answer ? initial[initial.length - 1] : null;
  const [answered, setAnswered] = useState(answeredInitial);
  const [current, setCurrent] = useState<InterviewRound | null>(pendingInitial);
  const [checkpoint, setCheckpoint] = useState(!pendingInitial && answeredInitial.length > 0 && answeredInitial.length % BATCH === 0);
  const [finished, setFinished] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const ask = () =>
    start(async () => {
      setError(null);
      const result = await nextQuestionAction(draftId);
      if (result.error) return setError(result.error);
      setCheckpoint(false);
      if (result.round) setCurrent(result.round);
      else setFinished(true);
    });

  const answer = (skipped: boolean) => {
    if (!current) return;
    const round = current;
    const reply = { chosen: skipped ? [] : chosen, other: skipped ? "" : other, skipped };
    start(async () => {
      setError(null);
      const result = await answerQuestionAction(draftId, reply);
      if (result.error) return setError(result.error);
      setAnswered((list) => [...list, { ...round, answer: { chosen: reply.chosen, other: reply.other, skipped } }]);
      setChosen([]);
      setOther("");
      setCurrent(null);
      if (result.atCheckpoint) setCheckpoint(true);
      else if (result.round) setCurrent(result.round);
      else setFinished(true);
    });
  };

  const round = answered.length + 1;

  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5 shadow-soft" aria-label="規劃前的提問">
      <div>
        <h2 className="font-semibold">規劃前的提問（選填）</h2>
        <p className="mt-1 text-xs text-muted">
          AI 每輪問一題，幫你把節奏、住宿、交通、取捨想清楚；選項可以多選，也可以自己寫或跳過。回答會成為草案的條件。每十輪會問你要不要繼續。
        </p>
      </div>

      {answered.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">已回答 {answered.length} 題</summary>
          <ol className="mt-2 flex flex-col gap-2">
            {answered.map((r, i) => (
              <li key={i}>
                <p className="font-medium">
                  {i + 1}. {r.question}
                </p>
                <p className="text-muted">
                  {r.answer?.skipped ? "（跳過）" : [...(r.answer?.chosen ?? []), r.answer?.other ?? ""].filter(Boolean).join("；")}
                </p>
              </li>
            ))}
          </ol>
        </details>
      )}

      {current ? (
        <form
          className="flex flex-col gap-3"
          aria-label={`第 ${round} 題`}
          onSubmit={(event) => {
            event.preventDefault();
            answer(false);
          }}
        >
          <p className="text-xs text-muted">第 {round} 題</p>
          <p className="font-display text-lg">{current.question}</p>
          {current.why && <p className="text-xs text-muted">{current.why}</p>}
          <div className="flex flex-col gap-1.5" role="group" aria-label="選項（可多選）">
            {current.options.map((option) => (
              <label key={option} className="flex items-start gap-2 rounded-xl border border-line px-3 py-2 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand/5">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={chosen.includes(option)}
                  onChange={(e) => setChosen((list) => (e.target.checked ? [...list, option] : list.filter((o) => o !== option)))}
                />
                {option}
              </label>
            ))}
          </div>
          <input className="field text-sm" value={other} onChange={(e) => setOther(e.target.value)} placeholder="其他想法（自己寫）" aria-label="其他想法" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending || (chosen.length === 0 && !other.trim())} className="btn-primary flex-1 text-sm">
              {pending ? "AI 想下一題…" : "下一題"}
            </button>
            <button type="button" disabled={pending} className="btn-ghost text-sm" onClick={() => answer(true)}>
              跳過這題
            </button>
          </div>
          <p className="text-xs text-muted">隨時可以停下來，直接請 AI 擬草案；沒回答的題目不會列入條件。</p>
        </form>
      ) : checkpoint ? (
        <div className="flex flex-col gap-2 rounded-2xl bg-paper p-4 text-sm" role="status">
          <p>已經問了 {answered.length} 題。要再問十題，還是直接請 AI 擬草案？</p>
          <button type="button" disabled={pending} className="btn-ghost text-sm" onClick={ask}>
            {pending ? "AI 想下一題…" : "再問十題"}
          </button>
        </div>
      ) : finished ? (
        <p className="rounded-2xl bg-paper p-3 text-sm" role="status">
          重要的事都問清楚了，可以請 AI 擬草案。
        </p>
      ) : (
        <button type="button" disabled={pending} className="btn-ghost text-sm" onClick={ask}>
          {pending ? "AI 想第一題…" : answered.length ? "繼續提問" : "開始提問"}
        </button>
      )}

      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
