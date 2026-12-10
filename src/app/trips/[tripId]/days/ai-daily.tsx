"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { splitDays } from "@/ai/daily-parts";
import type { AcceptOutcome } from "@/proposals/engine";

import { BusyOverlay } from "../../../_ui/busy-overlay";
import { requestDailyAction, startDailyBatchAction } from "../../ai-actions";

// 請 AI 排每日行程：只排這一天，或排整個城市段。已排好的項目會保留。
// 原本空白的日子排好直接採用並標示；已經有安排的，結果成為提案，到「AI 提案」分頁勾選。
// 城市段超過 7 天時，改用一鍵排行程只排這一段：拆成幾批逐批請 AI 排，每批一份提案，
// 避免一次的提案超過 80 項、執行超過 5 分鐘。

const mergeOutcomes = (outcomes: AcceptOutcome[]): AcceptOutcome => ({
  changedItemIds: [...new Set(outcomes.flatMap((o) => o.changedItemIds))],
  changedDayIds: [...new Set(outcomes.flatMap((o) => o.changedDayIds))],
  changedVariantIds: [...new Set(outcomes.flatMap((o) => o.changedVariantIds))],
  firstDate: outcomes.flatMap((o) => (o.firstDate ? [o.firstDate] : [])).sort()[0] ?? null,
});
export function AiDailyPanel({
  tripId,
  dayId,
  segmentId,
  city,
  segmentDays,
  onAccepted,
}: {
  tripId: string;
  dayId: string;
  segmentId: string;
  city: string;
  segmentDays: number;
  onAccepted: (outcome: AcceptOutcome | undefined, message?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [preferences, setPreferences] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [which, setWhich] = useState<"day" | "segment" | null>(null);
  const router = useRouter();
  const parts = splitDays(segmentDays).length;
  const [progress, setProgress] = useState<number | null>(null);

  // 逐批呼叫一鍵排行程的路由處理器，直到排完或某一批失敗。
  const askInParts = async () => {
    setError(null);
    setWhich("segment");
    const started = await startDailyBatchAction(tripId, preferences, segmentId);
    if (started.error) {
      setError(started.error);
      return;
    }
    const outcomes: AcceptOutcome[] = [];
    let needsReview = false;
    setProgress(1);
    try {
      for (let i = 0; i < parts + 2; i++) {
        const response = await fetch(`/api/trips/${tripId}/daily-batch`, { method: "POST" });
        const body = (await response.json().catch(() => ({}))) as { state?: string; error?: string; outcome?: AcceptOutcome | null };
        if (!response.ok || body.state === "failed") {
          setError(`${body.error ?? `排行程時發生錯誤（${response.status}）`}。已排好的批次保留，可到「AI 提案」分頁按「繼續」接著排。`);
          return;
        }
        if (body.state !== "ran") break;
        if (body.outcome) outcomes.push(body.outcome);
        else needsReview = true;
        setProgress(Math.min(parts, i + 2));
      }
    } catch {
      setError("連線中斷。已排好的批次保留，可到「AI 提案」分頁按「繼續」接著排。");
      return;
    } finally {
      setProgress(null);
      router.refresh();
    }
    // 有一批是提案（原本已有安排），到「AI 提案」分頁勾選；全部直接採用就留在原頁面標示。
    if (needsReview) {
      router.push(`/trips/${tripId}/proposals`);
      return;
    }
    setOpen(false);
    onAccepted(outcomes.length ? mergeOutcomes(outcomes) : undefined, `AI 分 ${parts} 批排好了，已直接採用；有變動的項目已標示出來`);
  };

  const ask = (target: "day" | "segment") => {
    setError(null);
    setWhich(target);
    startTransition(async () => {
      const result = await requestDailyAction(tripId, target === "day" ? { dayId } : { segmentId }, preferences);
      if (result?.error) setError(result.error);
      else if (result?.outcome) {
        setOpen(false);
        onAccepted(result.outcome, result.message);
      }
    });
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-full border border-brand/40 bg-card px-4 py-2 text-sm text-brand hover:bg-brand/10">
        請 AI 排行程
      </button>
    );
  }
  return (
    <section className="flex w-full basis-full flex-col gap-3 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft" aria-label="請 AI 排行程">
      <div>
        <h3 className="font-semibold">請 AI 排行程</h3>
        <p className="text-xs text-muted">
          已經排好的項目會保留，也會把「未排入」裡適合的地方排進來。原本空白的日子排好直接採用並標示出來；已經有安排的，結果是提案，看過再勾選。每次都會花費 token。
        </p>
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
      <BusyOverlay
        show={pending || progress !== null}
        message={
          progress !== null
            ? `AI 排${city}的 ${segmentDays} 天中（第 ${progress}/${parts} 批），每批約需兩三分鐘…`
            : which === "segment"
              ? `AI 排${city}的 ${segmentDays} 天中，約需一兩分鐘…`
              : "AI 排這一天中，約需半分鐘…"
        }
        hint="完成前請先不要離開這一頁"
      />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost text-sm">
          取消
        </button>
        <button type="button" disabled={pending || progress !== null} onClick={() => ask("day")} className="btn-ghost text-sm">
          只排這一天
        </button>
        <button
          type="button"
          disabled={pending || progress !== null}
          onClick={() => (parts > 1 ? void askInParts() : ask("segment"))}
          className="btn-primary text-sm"
        >
          {parts > 1 ? `排${city}全部 ${segmentDays} 天（分 ${parts} 批）` : `排${city}全部 ${segmentDays} 天`}
        </button>
      </div>
    </section>
  );
}
