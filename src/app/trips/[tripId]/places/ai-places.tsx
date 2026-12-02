"use client";

import { useState, useTransition } from "react";

import type { LodgingAdviceView } from "@/ai/cards";

import { mapsLink, shortDate } from "../../format";
import { requestCardsAction, requestLodgingAction } from "../../ai-actions";

const PRICE_BAND = { budget: "平價", mid: "中價位", upscale: "中高價位", luxury: "高價位" } as const;

/** 請 AI 為還沒有景點卡的地點寫卡（一次最多 8 個），結果是提案。 */
export function AiCardsButton({ tripId, missing }: { tripId: string; missing: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (missing === 0) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        className="btn-primary text-sm"
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await requestCardsAction(tripId);
            if (result?.error) setError(result.error);
          });
        }}
      >
        {pending ? "AI 查資料、寫景點卡中，約需一兩分鐘…" : `請 AI 寫景點卡（${Math.min(missing, 8)} 個）`}
      </button>
      <p className="text-xs text-muted">AI 會上網查門票與開放時間，附上取得日期；結果是提案，看過再採用。每次都會花費 token 與搜尋費用。</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type Segment = { id: string; city: string; checkIn: string; nights: number };

/** 每個城市段的住宿建議：建議區域、候選飯店（附地圖與訂房網站的搜尋連結，不顯示即時價格）。 */
export function LodgingSection({
  tripId,
  segments,
  advice,
  canUseAi,
}: {
  tripId: string;
  segments: Segment[];
  advice: Record<string, LodgingAdviceView>;
  canUseAi: boolean;
}) {
  return (
    <section className="flex flex-col gap-4" aria-label="住宿建議">
      <div>
        <h2 className="font-display text-2xl">住宿建議</h2>
        <p className="text-sm text-muted">依城市建議住宿區域與候選飯店。不顯示即時價格與空房，訂房前請到訂房網站確認。</p>
      </div>
      <ul className="flex flex-col gap-4">
        {segments.map((segment) => (
          <li key={segment.id}>
            <SegmentLodging tripId={tripId} segment={segment} advice={advice[segment.id] ?? null} canUseAi={canUseAi} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SegmentLodging({ tripId, segment, advice, canUseAi }: { tripId: string; segment: Segment; advice: LodgingAdviceView | null; canUseAi: boolean }) {
  const [asking, setAsking] = useState(false);
  const [preferences, setPreferences] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <article className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft" aria-label={`${segment.city}的住宿`}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-xl">
          {segment.city}
          <span className="ml-2 text-sm text-muted">
            {shortDate(segment.checkIn)} 起 {segment.nights} 晚
          </span>
        </h3>
        {canUseAi && !asking && (
          <button type="button" className="text-sm text-brand underline underline-offset-4" onClick={() => setAsking(true)}>
            {advice ? "請 AI 重新建議" : "請 AI 建議住宿"}
          </button>
        )}
      </header>

      {asking && (
        <form
          className="flex flex-col gap-2 rounded-2xl bg-paper p-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            startTransition(async () => {
              const result = await requestLodgingAction(tripId, segment.id, preferences);
              if (result.error) setError(result.error);
              else setAsking(false);
            });
          }}
        >
          <input
            className="field text-sm"
            value={preferences}
            onChange={(e) => setPreferences(e.target.value)}
            placeholder="偏好（可留空），例如：有電梯、近車站、兩間房"
            aria-label={`${segment.city}住宿的偏好`}
          />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost text-sm" onClick={() => setAsking(false)}>
              取消
            </button>
            <button type="submit" disabled={pending} className="btn-primary text-sm">
              {pending ? "AI 查資料中，約需一分鐘…" : "請 AI 建議"}
            </button>
          </div>
        </form>
      )}

      {advice ? (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-ink/90">{advice.summary}</p>
          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {advice.areas.map((area) => (
              <li key={area.name} className="rounded-2xl bg-paper p-3">
                <p className="font-medium">{area.name}</p>
                <p className="text-ink/80">{area.why}</p>
                {area.caveat && <p className="mt-1 text-xs text-muted">注意：{area.caveat}</p>}
              </li>
            ))}
          </ol>
          <ul className="flex flex-col divide-y divide-line" data-testid="hotel-list">
            {advice.hotels.map((hotel) => (
              <li key={hotel.placeId + hotel.name} className="flex flex-col gap-1 py-2">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{hotel.name}</span>
                  <span className="text-xs text-muted">
                    {hotel.area}・{PRICE_BAND[hotel.priceBand]}
                  </span>
                  {!hotel.verified && <span className="rounded-full bg-paper px-1.5 text-[11px] text-muted">未驗證</span>}
                </p>
                <p className="text-ink/80">{hotel.why}</p>
                <p className="flex flex-wrap gap-x-3 text-xs text-muted">
                  <span>{hotel.distanceNote}</span>
                  <a href={mapsLink({ name: hotel.name, providerPlaceId: hotel.providerPlaceId, verified: hotel.verified })} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
                    地圖
                  </a>
                  <a
                    href={`https://www.booking.com/searchresults.html?ss=${encodeURIComponent(`${hotel.name} ${segment.city}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2 hover:text-ink"
                  >
                    在訂房網站搜尋
                  </a>
                </p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">AI 建議於 {new Date(advice.createdAt).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" })}，僅供參考。</p>
        </div>
      ) : (
        <p className="text-sm text-muted">還沒有住宿建議。</p>
      )}
    </article>
  );
}
