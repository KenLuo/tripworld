"use client";

import { useState, useTransition } from "react";

import { requestItemConsultAction } from "../../ai-actions";

// 每張卡片的 AI 諮詢：說想怎麼改，AI 以整趟行程為背景提出調整（天數不變只改這一項，天數改變則通盤調整）。
// 結果是提案，送出後到「AI 提案」分頁看差異再決定。
export function AiConsult({ tripId, itemId, title, onClose }: { tripId: string; itemId: string; title: string; onClose: () => void }) {
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="mt-2 flex flex-col gap-2 rounded-2xl border border-brand/40 bg-paper p-3"
      aria-label={`問 AI：${title}`}
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await requestItemConsultAction(tripId, itemId, instruction);
          if (result?.error) setError(result.error);
        });
      }}
    >
      <textarea
        className="field min-h-16 text-sm"
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        placeholder="例如：改成下午去、換一家附近的餐廳、這裡想多待一天"
        aria-label={`想怎麼調整「${title}」`}
        required
        autoFocus
      />
      <p className="text-xs text-muted">天數不變只會調整這一項；要增減天數時，AI 會依整趟行程通盤調整。結果會成為提案，看過再決定。</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-ghost text-sm">
          取消
        </button>
        <button type="submit" disabled={pending} className="btn-primary text-sm">
          {pending ? "AI 思考中…" : "請 AI 建議"}
        </button>
      </div>
    </form>
  );
}
