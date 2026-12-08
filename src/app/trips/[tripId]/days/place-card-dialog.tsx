"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import type { TripPlaceCard } from "@/trip/read";

import { BusyOverlay } from "../../../_ui/busy-overlay";
import { requestCardsAction } from "../../ai-actions";
import { getPlaceCardAction } from "../places/actions";
import { Card } from "../places/place-cards";

// 每日畫面上點「景點卡」時，在原頁面打開景點卡；沒有卡時可以請 AI 寫（直接採用）或自己寫。

type Loaded = { place: TripPlaceCard | null; canEdit: boolean; canUseAi: boolean };

export function PlaceCardDialog({ tripId, placeId, onClose }: { tripId: string; placeId: string; onClose: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [writing, startWriting] = useTransition();

  const load = useCallback(async () => setData(await getPlaceCardAction(tripId, placeId)), [tripId, placeId]);

  useEffect(() => {
    let alive = true;
    getPlaceCardAction(tripId, placeId).then((result) => alive && setData(result));
    return () => {
      alive = false;
    };
  }, [tripId, placeId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !writing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, writing]);

  const askAi = () => {
    setError(null);
    startWriting(async () => {
      const result = await requestCardsAction(tripId, [placeId]);
      if (result.error) setError(result.error);
      await load();
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget && !writing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="景點卡"
        className="flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-t-3xl bg-paper p-4 shadow-soft sm:rounded-3xl"
        data-testid="place-card-dialog"
      >
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="btn-ghost text-sm" aria-label="關閉景點卡">
            關閉
          </button>
        </div>
        {!data ? (
          <p className="p-6 text-center text-sm text-muted">讀取中…</p>
        ) : !data.place ? (
          <p className="p-6 text-center text-sm text-muted">這個地點還沒有景點卡的資料。</p>
        ) : (
          <Card
            tripId={tripId}
            place={data.place}
            canEdit={data.canEdit}
            onSaved={load}
            extra={
              data.canUseAi && (
                <div className="flex flex-col items-start gap-1">
                  <button type="button" className="btn-primary text-sm" disabled={writing} onClick={askAi}>
                    請 AI 寫這張景點卡
                  </button>
                  <p className="text-xs text-muted">AI 會上網查門票、開放時間與官網；寫好直接放進景點卡。</p>
                  {error && (
                    <p role="alert" className="text-sm text-danger">
                      {error}
                    </p>
                  )}
                </div>
              )
            }
          />
        )}
      </div>
      <BusyOverlay show={writing} message="AI 查資料、寫景點卡中，約需一分鐘…" hint="完成前請先不要離開這一頁" />
    </div>
  );
}
