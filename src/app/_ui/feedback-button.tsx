"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import {
  DEFAULT_FEEDBACK_TYPE,
  FEEDBACK_AUTO_CLOSE_MS,
  FEEDBACK_TYPES,
  type FeedbackType,
  MAX_DESCRIPTION,
  shouldAutoCloseFeedback,
} from "@/feedback/feedback";

import { useVisibleBox } from "./visual-viewport";

// 頂端列的「回饋」（docs/feedback-pipeline.md）：只對系統擁有者顯示。送出後在 GitHub 建立 issue，
// 自動帶上目前頁面與畫面尺寸；不帶行程內容。成功建立 issue 後顯示結果，1 秒後自動關閉；失敗時不關。

type Result = { kind: "done"; number: number; url: string } | { kind: "error"; message: string } | null;

export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full px-2.5 py-1.5 hover:bg-card sm:px-3"
        aria-haspopup="dialog"
      >
        回饋
      </button>
      {/* 頂端列有 backdrop-blur，會把 fixed 的子元素限制在頂端列內，所以掛到 body。 */}
      {open && createPortal(<FeedbackDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const pathname = usePathname();
  const [type, setType] = useState<FeedbackType>(DEFAULT_FEEDBACK_TYPE);
  const [description, setDescription] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result>(null);
  // iPhone 的鍵盤只縮小看得到的範圍，視窗要跟著它往上推，送出按鈕才不會被鍵盤擋住（#70）。
  const box = useVisibleBox();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!shouldAutoCloseFeedback(result)) return;
    const timer = window.setTimeout(onClose, FEEDBACK_AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [result, onClose]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setResult(null);
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          description,
          path: pathname,
          viewport: { width: window.innerWidth, height: window.innerHeight },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; number?: number; url?: string };
      if (response.ok && typeof data.number === "number" && typeof data.url === "string") {
        setResult({ kind: "done", number: data.number, url: data.url });
        setDescription("");
      } else {
        setResult({ kind: "error", message: data.error ?? "回饋送出失敗，請稍後再試" });
      }
    } catch {
      setResult({ kind: "error", message: "網路連線失敗，請稍後再試" });
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-6"
      style={box ? { top: box.top, bottom: "auto", height: box.height } : undefined}
      data-testid="feedback-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="送出回饋"
        onSubmit={submit}
        className="flex max-h-[90%] w-full max-w-lg flex-col rounded-t-3xl bg-paper text-ink shadow-soft sm:rounded-3xl"
        data-testid="feedback-dialog"
      >
        {/* 標題列與送出按鈕固定在視窗上下緣，鍵盤彈出、空間變小時只捲動中間的內容。 */}
        <div className="flex items-center justify-between gap-2 px-4 pt-4">
          <h2 className="font-display text-lg font-semibold">送出回饋</h2>
          <button type="button" onClick={onClose} className="btn-ghost shrink-0 text-sm" aria-label="關閉回饋">
            關閉
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">回饋類型</legend>
            {(Object.keys(FEEDBACK_TYPES) as FeedbackType[]).map((key) => (
              <label
                key={key}
                className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                  type === key ? "border-brand bg-brand text-brand-ink" : "border-line bg-card text-ink"
                }`}
              >
                <input
                  type="radio"
                  name="feedback-type"
                  value={key}
                  checked={type === key}
                  onChange={() => setType(key)}
                  className="sr-only"
                />
                {FEEDBACK_TYPES[key].label}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            <span>描述</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={MAX_DESCRIPTION}
              rows={6}
              required
              placeholder="遇到什麼狀況、預期應該怎樣，或想要的改變"
              className="field"
            />
          </label>
          <p className="text-xs text-muted">會一併送出目前頁面（{pathname}）、畫面尺寸與裝置；不含行程內容。</p>
          {result?.kind === "done" && (
            <p role="status" className="rounded-2xl bg-season-bg p-3 text-sm text-season-deep">
              已送出，建立了{" "}
              <a href={result.url} target="_blank" rel="noreferrer" className="underline">
                #{result.number}
              </a>
              。
            </p>
          )}
          {result?.kind === "error" && (
            <p role="alert" className="text-sm text-danger">
              {result.message}
            </p>
          )}
        </div>
        <div className="flex justify-end px-4 pb-4">
          <button type="submit" className="btn-primary" disabled={sending || !description.trim()}>
            {sending ? "送出中…" : "送出"}
          </button>
        </div>
      </form>
    </div>
  );
}
