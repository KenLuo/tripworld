"use client";

import { useEffect } from "react";

import { ArrangementsPanel, type ArrangementView } from "../../../_ui/arrangements-panel";

// 每日畫面上的「匯入確認信」：打開與行程頁相同的「已確定的安排」，核對後的安排會放進對應那一天。

export function ArrangementsDialog({
  tripId,
  items,
  conflicts,
  canEdit,
  canImport,
  placed,
  onChanged,
  onClose,
}: {
  tripId: string;
  items: ArrangementView[];
  conflicts: string[];
  canEdit: boolean;
  canImport: boolean;
  /** 最近一次放進行程的那一天（例如「Day 27・2/28」）。 */
  placed: string | null;
  onChanged: (dates: (string | undefined)[]) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="匯入確認信"
        className="flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-t-3xl bg-paper p-4 shadow-soft sm:rounded-3xl"
        data-testid="arrangements-dialog"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted">從確認信整理出來的安排要先核對，核對後才會放進對應那一天的行程。</p>
          <button type="button" onClick={onClose} className="btn-ghost shrink-0 text-sm" aria-label="關閉匯入確認信">
            關閉
          </button>
        </div>
        {placed && (
          <p role="status" className="rounded-2xl bg-season-bg p-3 text-sm text-season-deep">
            已放進 {placed}，關閉後就會看到。
          </p>
        )}
        <ArrangementsPanel
          target={{ kind: "trip", id: tripId }}
          items={items}
          conflicts={conflicts}
          canEdit={canEdit}
          canImport={canImport}
          onChanged={onChanged}
        />
      </div>
    </div>
  );
}
