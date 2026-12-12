"use client";

import { useState, useTransition } from "react";

import type { RecordAssistDraft, RecordAssistTarget } from "@/ai/record-assist";

import { BusyOverlay } from "../../../_ui/busy-overlay";
import { assistRecordAction } from "./record-actions";

// 補記的「AI 整理」（#122）：把短文或網址交給 AI 整理成地點、說明與景點卡欄位。
// 結果只是草稿：使用者可以修改，按確認後才由呼叫端寫入；需要網路，沒有網路時按鈕停用。

/** 「AI 整理」按鈕：回傳草稿給 onDraft。 */
export function AssistButton({
  tripId,
  target,
  text,
  onDraft,
}: {
  tripId: string;
  target: RecordAssistTarget;
  text: string;
  onDraft: (draft: RecordAssistDraft) => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={pending || !text.trim()}
        onClick={() => {
          setError(null);
          if (!navigator.onLine) {
            setError("AI 整理要連上網路才能用");
            return;
          }
          start(async () => {
            try {
              const result = await assistRecordAction(tripId, target, text);
              if (result.error) setError(result.error);
              else if (result.draft) onDraft(result.draft);
            } catch {
              setError("AI 整理失敗，請再試一次");
            }
          });
        }}
        className="btn-ghost min-h-11 text-sm"
      >
        AI 整理
      </button>
      <BusyOverlay show={pending} message="AI 查資料、整理中，約需半分鐘…" hint="完成前請先不要離開這一頁" />
      {error && (
        <p role="alert" className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}

/** AI 整理的結果，可修改；地點與標題由呼叫端處理。 */
export function AssistReview({ draft, onChange }: { draft: RecordAssistDraft; onChange: (draft: RecordAssistDraft) => void }) {
  const card = (patch: Partial<RecordAssistDraft["card"]>) => onChange({ ...draft, card: { ...draft.card, ...patch } });
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-brand/40 bg-paper p-3 text-sm" data-testid="record-assist">
      <p className="text-xs text-muted">
        AI 整理的結果，確認前可以修改。{draft.placeName ? `地點：${draft.placeName}` : "沒有對到特定地點"}
        {draft.notice && `（${draft.notice}）`}
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">補充說明（寫進項目）</span>
        <textarea
          className="field text-sm"
          rows={3}
          maxLength={2000}
          value={draft.description}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
          aria-label="補充說明"
        />
      </label>
      {draft.placeId && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs text-muted">景點卡（只補還空著的欄位，不覆蓋已寫好的）</legend>
          <input className="field text-sm" maxLength={200} value={draft.card.blurb} onChange={(e) => card({ blurb: e.target.value })} placeholder="一句話簡介" aria-label="一句話簡介" />
          <input className="field text-sm" maxLength={40} value={draft.card.area} onChange={(e) => card({ area: e.target.value })} placeholder="區域" aria-label="區域" />
          <input className="field text-sm" maxLength={500} value={draft.card.website} onChange={(e) => card({ website: e.target.value })} placeholder="官網 https://…" aria-label="官網" />
        </fieldset>
      )}
    </div>
  );
}
