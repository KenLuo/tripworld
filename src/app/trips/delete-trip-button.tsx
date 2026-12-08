"use client";

import { useState, useTransition } from "react";

import { TrashIcon } from "../_ui/icons";
import { deleteTripAction } from "./actions";

/** 行程列表卡片上的刪除按鈕。刪除無法還原，先在卡片上確認一次。 */
export function DeleteTripButton({ tripId, title }: { tripId: string; title: string }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => {
          setError(undefined);
          setConfirming(true);
        }}
        aria-label={`刪除「${title}」`}
        className="absolute top-3 right-3 rounded-full bg-card/80 p-2 text-muted backdrop-blur transition hover:text-danger"
      >
        <TrashIcon size={16} />
      </button>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-label={`確認刪除「${title}」`}
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-3xl bg-card/95 p-6 text-center backdrop-blur"
    >
      <p className="font-display text-lg">刪除「{title}」？</p>
      <p className="text-sm text-muted">城市段、每日行程、景點卡、訂位與 AI 提案會一起刪除，無法還原。</p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await deleteTripAction(tripId);
              if (result.error) setError(result.error);
            })
          }
          className="rounded-full bg-danger px-4 py-2 text-sm font-semibold text-paper disabled:opacity-50"
        >
          {pending ? "刪除中…" : "確定刪除"}
        </button>
        <button type="button" disabled={pending} onClick={() => setConfirming(false)} className="btn-ghost">
          取消
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
