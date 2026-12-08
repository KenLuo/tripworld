"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

// AI 提案或查資料時凍結整頁：蓋上一層半透明遮罩、顯示小動畫與說明，避免等待中又按到別的地方。
// 遮罩期間鎖住捲動；結束後自動解除。
export function BusyOverlay({ show, message, hint }: { show: boolean; message: string; hint?: string }) {
  useEffect(() => {
    if (!show) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [show]);

  if (!show || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-paper/70 p-6 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-busy="true"
      aria-label={message}
      data-testid="busy-overlay"
    >
      <div className="flex max-w-sm flex-col items-center gap-4 rounded-3xl border border-line bg-card px-8 py-7 text-center shadow-soft">
        <span className="busy-orbit" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <p className="font-medium" aria-live="polite">
          {message}
        </p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
    </div>,
    document.body,
  );
}
