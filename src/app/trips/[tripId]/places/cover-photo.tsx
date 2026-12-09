"use client";

import { useState, useTransition } from "react";

import type { TripPlaceCard } from "@/trip/read";

import { setPlaceCoverAction } from "./actions";

// 景點卡在去過之後改用自己拍的照片（里程碑三 T29）。照片取自這個地點的旅途記錄；
// 改回示意圖時只清掉封面，示意圖本身還在。

export function CoverPhotoFigure({ cover, name }: { cover: NonNullable<TripPlaceCard["cover"]>; name: string }) {
  return (
    <figure className="relative overflow-hidden rounded-2xl bg-paper" data-testid="place-cover">
      <a href={cover.url} target="_blank" rel="noreferrer" title="開啟大圖">
        {/* 照片存在 R2，網址是限時簽章。 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cover.thumbUrl} alt={`${name}（我們拍的）`} loading="lazy" className="aspect-[3/2] w-full object-cover" />
      </a>
      <figcaption className="absolute bottom-2 left-2 rounded-full bg-card/90 px-2 py-0.5 text-xs text-muted shadow-soft">我們拍的</figcaption>
    </figure>
  );
}

export function CoverPicker({ tripId, place }: { tripId: string; place: TripPlaceCard }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const choose = (photoId: string | null) =>
    startTransition(async () => {
      setError(null);
      const result = await setPlaceCoverAction(tripId, place.placeId, photoId);
      if (result.error) setError(result.error);
      else setOpen(false);
    });

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="flex flex-wrap gap-x-3">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-muted underline underline-offset-4 hover:text-ink">
          {place.cover ? "換一張照片" : "改用自己的照片"}
        </button>
        {place.cover && (
          <button type="button" disabled={pending} onClick={() => choose(null)} className="text-muted underline underline-offset-4 hover:text-ink">
            改回示意圖
          </button>
        )}
      </p>
      {open && (
        <ul className="grid grid-cols-4 gap-1.5" aria-label="選一張當景點卡的照片">
          {place.photoChoices.map((photo) => (
            <li key={photo.id}>
              <button
                type="button"
                disabled={pending}
                onClick={() => choose(photo.id)}
                aria-label="用這張"
                aria-pressed={place.cover?.id === photo.id}
                className="block w-full overflow-hidden rounded-lg ring-season-deep aria-pressed:ring-2 disabled:opacity-50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.thumbUrl} alt="旅途照片" loading="lazy" className="aspect-square w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
