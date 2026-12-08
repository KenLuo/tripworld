"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type { DailyBatchView } from "@/ai/daily-batch";
import type { AcceptOutcome } from "@/proposals/engine";

import type { ActionResult } from "../../action-utils";
import { continueDailyBatchAction, finishDailyBatchAction, rerunBatchSegmentAction, startDailyBatchAction } from "../../ai-actions";
import { daysUrl, saveHighlight } from "../highlight";

// 一鍵排整趟每日行程：依城市段順序逐段請 AI 排，每段一份提案，排好一段就能先審閱。
// 由這個頁面逐段呼叫路由處理器推動；頁面關掉就停，回來時詢問才繼續。

const STATUS_LABEL: Record<DailyBatchView["segments"][number]["status"], string> = {
  pending: "待排",
  running: "AI 排行程中…",
  done: "已排好",
  failed: "失敗",
  skipped: "略過",
  interrupted: "中斷",
};

const PROPOSAL_LABEL = { pending: "待決定", accepted: "已採用", partially_accepted: "部分採用", rejected: "已拒絕" } as const;

export function DailyBatchPanel({
  tripId,
  batch,
  segmentCount,
  partCount,
  dayCount,
  quotaLeft,
}: {
  tripId: string;
  batch: DailyBatchView | null;
  segmentCount: number;
  /** 要呼叫幾次 AI：長的城市段會拆成幾批。 */
  partCount: number;
  dayCount: number;
  quotaLeft: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [preferences, setPreferences] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [looping, setLooping] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = looping || pending;

  // 逐段呼叫，直到沒有待排的段落、某段失敗，或連線中斷。
  // 原本空白的段落排好後直接採用：記下標示，全部排完時跳到第一個有變動的日子。
  const runLoop = async () => {
    setLooping(true);
    let firstDate: string | null = null;
    let finished = false;
    let saved = false;
    try {
      for (let i = 0; i < 60; i++) {
        const response = await fetch(`/api/trips/${tripId}/daily-batch`, { method: "POST" });
        const body = (await response.json().catch(() => ({}))) as { state?: string; error?: string; outcome?: AcceptOutcome | null };
        if (body.outcome) {
          // 這次一鍵排的第一段蓋掉舊標示，之後各段合併。
          saveHighlight(tripId, body.outcome, saved);
          saved = true;
          if (body.outcome.firstDate && (!firstDate || body.outcome.firstDate < firstDate)) firstDate = body.outcome.firstDate;
        }
        router.refresh();
        if (!response.ok) {
          setError(body.error ?? `排行程時發生錯誤（${response.status}），請按「繼續」再試`);
          break;
        }
        if (body.state === "failed") {
          setError(body.error ?? "這一段沒有排成功");
          break;
        }
        if (body.state !== "ran") {
          finished = true;
          break;
        }
      }
    } catch {
      setError("連線中斷，請按「繼續」接著排");
    } finally {
      setLooping(false);
      if (finished && firstDate) router.push(daysUrl(tripId, firstDate));
      else router.refresh();
    }
  };

  const step = (action: () => Promise<ActionResult>) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      void runLoop();
    });
  };

  const active = batch?.active ? batch : null;
  const askToContinue = active && !busy && !active.running && active.waiting > 0;

  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft" aria-label="一鍵排每日行程" data-testid="daily-batch">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">一鍵排每日行程</h2>
          <p className="text-xs text-muted">
            依城市段的順序一段一段請 AI 排，超過 7 天的城市段拆成幾批。原本空白的段落排好直接採用，全部排完會跳到每日行程並標示；已經排過的段落成為提案，看過再勾選。頁面關掉會暫停。
          </p>
        </div>
        {!active && !open && (
          <button type="button" onClick={() => setOpen(true)} className="btn-primary text-sm" disabled={busy || segmentCount === 0}>
            {batch ? "再排一次整趟" : "開始"}
          </button>
        )}
      </div>

      {!active && open && (
        <div className="flex flex-col gap-2">
          <p className="text-sm" data-testid="daily-batch-estimate">
            會依序排 {partCount} 段（共 {dayCount} 天{partCount > segmentCount ? "，超過 7 天的城市分批排" : ""}），約用 {partCount} 次 AI；今天還剩 {quotaLeft} 次。
          </p>
          <textarea
            className="field min-h-16 text-sm"
            value={preferences}
            onChange={(e) => setPreferences(e.target.value)}
            placeholder="偏好（可留空），每一段都會參考，例如：早上不要太早、想吃在地小館"
            aria-label="一鍵排行程的偏好"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost text-sm">
              取消
            </button>
            <button type="button" disabled={busy} onClick={() => step(() => startDailyBatchAction(tripId, preferences))} className="btn-primary text-sm">
              {pending ? "準備中…" : `排 ${partCount} 段`}
            </button>
          </div>
        </div>
      )}

      {askToContinue && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3" data-testid="daily-batch-continue">
          <p className="text-sm">還有 {active.waiting} 段沒有排，要繼續嗎？（今天還剩 {quotaLeft} 次 AI）</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => step(() => finishDailyBatchAction(tripId))} className="btn-ghost text-sm" disabled={busy}>
              結束這次
            </button>
            <button type="button" onClick={() => step(() => continueDailyBatchAction(tripId))} className="btn-primary text-sm" disabled={busy}>
              繼續
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {batch && batch.segments.length > 0 && (
        <ol className="flex flex-col gap-2">
          {batch.segments.map((s) => (
            <li key={s.position} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line px-3 py-2 text-sm" data-testid="daily-batch-segment">
              <span>
                <span className="font-medium">{s.city}</span>
                <span className="text-muted"> · {s.range ? `${s.range}（${s.days} 天）` : `${s.days} 天`}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className={s.status === "failed" || s.status === "interrupted" ? "text-danger" : s.status === "done" ? "text-ok" : "text-muted"}>
                  {looping && s.status === "pending" ? "等待中" : STATUS_LABEL[s.status]}
                  {s.proposalStatus && `（提案${PROPOSAL_LABEL[s.proposalStatus]}）`}
                </span>
                {s.proposalId && s.proposalStatus === "pending" && (
                  <a href={`#proposal-${s.proposalId}`} className="text-brand underline-offset-2 hover:underline">
                    看提案
                  </a>
                )}
              </span>
              {s.status === "failed" && s.error && <p className="w-full text-xs text-danger">{s.error}</p>}
              {s.priorChanged && (
                <p className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-muted" data-testid="daily-batch-prior-changed">
                  前面的城市有變動，這一段可能需要調整。
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    disabled={busy || (!!active && active.id !== batch.id)}
                    onClick={() => step(() => rerunBatchSegmentAction(tripId, s.position))}
                  >
                    重新排這段
                  </button>
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
