"use client";

import { useRef, useState, useTransition } from "react";

import type { ImageProviderId } from "@/illustrations/provider";

import { generateIllustrationAction } from "./illustration-actions";

// 景點示意圖（T23）的畫面：圖固定標示「示意圖」；可編輯的成員可逐張或一次為所有景點產生。

export type Illustration = { url: string; thumbUrl: string };

export function IllustrationFigure({ illustration, name }: { illustration: Illustration; name: string }) {
  return (
    <figure className="relative overflow-hidden rounded-2xl bg-paper" data-testid="place-illustration">
      <a href={illustration.url} target="_blank" rel="noreferrer" title="開啟大圖">
        {/* 圖存在 R2，網址是限時簽章；不經 Next 的圖片最佳化（那會改由伺服器代取）。 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={illustration.thumbUrl} alt={`${name}的示意圖`} loading="lazy" className="aspect-[3/2] w-full object-cover" />
      </a>
      <figcaption className="absolute bottom-2 left-2 rounded-full bg-card/90 px-2 py-0.5 text-xs text-muted shadow-soft">示意圖・AI 繪製</figcaption>
    </figure>
  );
}

/** 一張卡的「產生示意圖」。compare 給管理者試產比較用。 */
export function IllustrateButton({ tripId, placeId, compare, label }: { tripId: string; placeId: string; compare?: ImageProviderId; label?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        className="text-sm text-muted underline underline-offset-4 hover:text-ink disabled:no-underline"
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await generateIllustrationAction(tripId, placeId, compare);
            if (result.error) setError(result.error);
          });
        }}
      >
        {pending ? "繪製中，約需半分鐘…" : (label ?? "產生示意圖")}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** 依序為還沒有示意圖的景點產生（一次一張，可隨時停止）；遇到錯誤（例如達上限）就停下並說明。 */
export function IllustrateAllButton({ tripId, placeIds }: { tripId: string; placeIds: string[] }) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);
  if (placeIds.length === 0 && !progress) return null;

  const start = async () => {
    stop.current = false;
    setError(null);
    const queue = [...placeIds];
    setProgress({ done: 0, total: queue.length });
    for (let i = 0; i < queue.length; i++) {
      if (stop.current) break;
      const result = await generateIllustrationAction(tripId, queue[i]);
      if (result.error) {
        setError(result.error);
        break;
      }
      setProgress({ done: i + 1, total: queue.length });
    }
    setProgress(null);
  };

  return (
    <div className="flex flex-col items-start gap-1" data-testid="illustrate-all">
      {progress ? (
        <div className="flex items-center gap-3 text-sm">
          <span>
            繪製示意圖中：{progress.done} / {progress.total}
          </span>
          <button type="button" className="btn-ghost text-sm" onClick={() => (stop.current = true)}>
            畫完這張就停
          </button>
        </div>
      ) : (
        <button type="button" className="btn-ghost text-sm" onClick={start}>
          為還沒有示意圖的景點產生（{placeIds.length} 個）
        </button>
      )}
      <p className="text-xs text-muted">每個地點只畫一次，其他行程也會用到同一張。每張約半分鐘，費用約 0.05 美元；每趟行程有張數上限。</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
