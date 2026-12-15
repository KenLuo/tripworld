"use client";

import { useMemo, useState, useTransition } from "react";

import type { TripPlaceCard } from "@/trip/read";

import { ExternalIcon, PinIcon, PlusIcon, StarIcon } from "../../../_ui/icons";
import { LinkedText } from "../../../_ui/linked-text";
import { mapsLink, shortDate } from "../../format";
import { type CardInput, saveCardAction } from "./actions";
import { CoverPhotoFigure, CoverPicker } from "./cover-photo";
import { IllustrateAllButton, IllustrateButton, IllustrationFigure } from "./illustrations";

type Filter = "all" | "with" | "without";

const fetchedDate = (iso: string) => new Date(iso).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });

// 景點卡：依區域分組，可篩選有沒有景點卡；可編輯時每張卡都能修改。
export function PlaceCards({
  tripId,
  places,
  canEdit,
  canIllustrate = false,
  aiButton,
}: {
  tripId: string;
  places: TripPlaceCard[];
  canEdit: boolean;
  canIllustrate?: boolean;
  aiButton?: React.ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  // 長行程（T22）：依城市段篩選，城市依第一次排到的日期排序（列表本身已依日期排序）。
  const cities = useMemo(() => [...new Set(places.map((p) => p.city).filter((c): c is string => !!c))], [places]);
  const [city, setCity] = useState<string | null>(null);
  const shown = places.filter(
    (p) => (filter === "all" ? true : filter === "with" ? !!p.card : !p.card) && (city === null || p.city === city),
  );
  const groups = useMemo(() => {
    const map = new Map<string, TripPlaceCard[]>();
    for (const place of shown) {
      const key = place.card?.area || place.city || "未排入";
      map.set(key, [...(map.get(key) ?? []), place]);
    }
    return [...map.entries()];
  }, [shown]);
  const withCard = places.filter((p) => p.card).length;

  return (
    <section className="flex flex-col gap-6" aria-label="景點卡">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">景點</h2>
          <p className="text-sm text-muted">
            這趟行程用到 {places.length} 個地方，{withCard} 個有景點卡。門票與開放時間附資料取得日期，出發前請再確認。
          </p>
        </div>
        <div className="flex gap-1.5" role="radiogroup" aria-label="篩選景點卡">
          {(
            [
              ["all", "全部"],
              ["with", "有景點卡"],
              ["without", "還沒有"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filter === value}
              onClick={() => setFilter(value)}
              className={`rounded-full px-3 py-1 text-sm ${filter === value ? "bg-ink text-paper" : "border border-line bg-card text-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {cities.length > 1 && (
        <div className="-mt-3 flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="依城市篩選">
          {[null, ...cities].map((value) => (
            <button
              key={value ?? "all"}
              type="button"
              role="radio"
              aria-checked={city === value}
              onClick={() => setCity(value)}
              data-testid="place-city-filter"
              className={`shrink-0 rounded-full px-3 py-1 text-sm whitespace-nowrap ${city === value ? "bg-ink text-paper" : "border border-line bg-card text-muted"}`}
            >
              {value ?? "所有城市"}
              {value && <span className="ml-1 text-xs opacity-70">{places.filter((p) => p.city === value).length}</span>}
            </button>
          ))}
        </div>
      )}

      {aiButton}

      {canIllustrate && <IllustrateAllButton tripId={tripId} placeIds={places.filter((p) => !p.illustration).map((p) => p.placeId)} />}

      {places.length === 0 && <p className="text-muted">每日行程裡還沒有景點、餐廳或活動。排了地點之後，這裡會列出它們的景點卡。</p>}

      {groups.map(([area, list]) => (
        <div key={area} className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold tracking-wide text-muted">{area}</h3>
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {list.map((place) => (
              <li key={place.placeId} id={`place-${place.placeId}`} className="scroll-mt-28">
                <Card tripId={tripId} place={place} canEdit={canEdit} canIllustrate={canIllustrate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** 一張景點卡；景點頁與每日畫面的彈出視窗共用。onSaved 在手動修改存好後呼叫。 */
export function Card({
  tripId,
  place,
  canEdit,
  canIllustrate = false,
  onSaved,
  extra,
}: {
  tripId: string;
  place: TripPlaceCard;
  canEdit: boolean;
  canIllustrate?: boolean;
  onSaved?: () => void;
  /** 沒有景點卡時額外顯示的內容（例如請 AI 寫卡的按鈕）。 */
  extra?: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const card = place.card;

  return (
    <article className="flex h-full flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft" aria-label={place.name} data-testid="place-card">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-display text-xl">
            {place.name}
            {place.visit && (
              <span className="ml-2 inline-flex items-center rounded-full border border-brand/40 px-2 py-0.5 align-middle text-xs text-brand" data-testid="visit-badge">
                {place.visit}
              </span>
            )}
            {card?.isMustSee && (
              <span className="ml-2 inline-flex items-center gap-0.5 align-middle text-xs text-brand">
                <StarIcon size={12} filled /> 必訪
              </span>
            )}
          </h4>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {place.localName && place.localName !== place.name && <span>{place.localName}</span>}
            <a href={mapsLink(place)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-ink">
              <PinIcon size={12} /> 地圖
            </a>
            {card?.website && (
              <a
                href={card.website}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-ink"
                data-testid="place-website"
              >
                <ExternalIcon size={12} /> 官網
              </a>
            )}
            {!place.verified && <span className="rounded-full bg-paper px-1.5">未驗證</span>}
            {place.dates.length > 0 ? <span>排在 {place.dates.map(shortDate).join("、")}</span> : <span>未排入</span>}
          </p>
        </div>
        {canEdit && !editing && (
          <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-sm text-muted underline underline-offset-4 hover:text-ink" aria-label={`編輯「${place.name}」的景點卡`}>
            {card ? "編輯" : "寫景點卡"}
          </button>
        )}
      </header>

      {place.cover ? (
        <CoverPhotoFigure cover={place.cover} name={place.name} />
      ) : place.illustration ? (
        <IllustrationFigure illustration={place.illustration} name={place.name} />
      ) : (
        canIllustrate && !editing && <IllustrateButton tripId={tripId} placeId={place.placeId} />
      )}
      {canEdit && !editing && place.photoChoices.length > 0 && <CoverPicker tripId={tripId} place={place} />}

      {editing ? (
        <CardForm
          tripId={tripId}
          place={place}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onSaved?.();
          }}
        />
      ) : card ? (
        <div className="flex flex-col gap-3 text-sm">
          {card.blurb && <LinkedText text={card.blurb} className="block text-ink/90" />}
          {card.sections.map((section, index) => (
            <div key={index}>
              <p className="text-xs font-semibold text-muted">{section.label}</p>
              <LinkedText text={section.body} className="block whitespace-pre-line" />
            </div>
          ))}
          {card.tips.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-ink/90">
              {card.tips.map((tip, index) => (
                <li key={index}>
                  <LinkedText text={tip} />
                </li>
              ))}
            </ul>
          )}
          {(card.ticketInfo || card.hoursInfo) && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-2xl bg-paper p-3 text-sm">
              {card.ticketInfo && (
                <>
                  <dt className="text-muted">門票</dt>
                  <dd>
                    <LinkedText text={card.ticketInfo} />
                  </dd>
                </>
              )}
              {card.hoursInfo && (
                <>
                  <dt className="text-muted">時間</dt>
                  <dd>
                    <LinkedText text={card.hoursInfo} />
                  </dd>
                </>
              )}
              {card.infoFetchedAt && (
                <dd className="col-span-2 text-xs text-muted" data-testid="info-fetched-at">
                  資料取得於 {fetchedDate(card.infoFetchedAt)}・{card.source === "ai" ? "AI 搜尋整理" : "自己填寫"}，出發前請再確認
                </dd>
              )}
            </dl>
          )}
        </div>
      ) : (
        <>
          {place.previous ? (
            <div className="flex flex-col gap-2 rounded-2xl bg-paper p-3 text-sm" data-testid="previous-card">
              <p className="text-xs text-muted">「{place.previous.tripTitle}」寫過這個地方的景點卡</p>
              {place.previous.blurb && <p className="text-ink/90">{place.previous.blurb}</p>}
              {canEdit && (
                <button type="button" onClick={() => setEditing(true)} className="btn-ghost self-start text-sm">
                  沿用到這趟
                </button>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">還沒有景點卡。</p>
          )}
          {extra}
        </>
      )}
    </article>
  );
}

function CardForm({ tripId, place, onDone }: { tripId: string; place: TripPlaceCard; onDone: (saved: boolean) => void }) {
  const card = place.card;
  // 沒有卡時，以以前行程寫過的卡為底稿（門票與時間不沿用），存之前可以修改。
  const base = card ?? place.previous;
  const [value, setValue] = useState<CardInput>({
    area: base?.area ?? place.city ?? "",
    isMustSee: card?.isMustSee ?? false,
    isOptional: card?.isOptional ?? false,
    blurb: base?.blurb ?? "",
    sections: base?.sections ?? [],
    tips: base?.tips ?? [],
    ticketInfo: card?.ticketInfo ?? "",
    hoursInfo: card?.hoursInfo ?? "",
    website: base?.website ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<CardInput>) => setValue((v) => ({ ...v, ...patch }));

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await saveCardAction(tripId, place.placeId, value);
          if (result.error) setError(result.error);
          else onDone(true);
        });
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">區域</span>
          <input className="field text-sm" value={value.area} onChange={(e) => set({ area: e.target.value })} aria-label="區域" placeholder="例如：貝倫區" />
        </label>
        <div className="flex items-end gap-3 pb-2 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={value.isMustSee} onChange={(e) => set({ isMustSee: e.target.checked })} /> 必訪
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={value.isOptional} onChange={(e) => set({ isOptional: e.target.checked })} /> 備案
          </label>
        </div>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">一句話簡介</span>
        <input className="field text-sm" value={value.blurb} onChange={(e) => set({ blurb: e.target.value })} aria-label="一句話簡介" />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-muted">分段介紹</legend>
        {value.sections.map((section, index) => (
          <div key={index} className="flex flex-col gap-1 rounded-2xl border border-line p-2">
            <div className="flex gap-2">
              <input
                className="field min-w-0 flex-1 text-sm"
                value={section.label}
                onChange={(e) => set({ sections: value.sections.map((s, i) => (i === index ? { ...s, label: e.target.value } : s)) })}
                placeholder="標題，例如：歷史"
                aria-label={`第 ${index + 1} 段標題`}
              />
              <button type="button" className="text-sm text-muted hover:text-danger" onClick={() => set({ sections: value.sections.filter((_, i) => i !== index) })}>
                移除
              </button>
            </div>
            <textarea
              className="field min-h-16 text-sm"
              value={section.body}
              onChange={(e) => set({ sections: value.sections.map((s, i) => (i === index ? { ...s, body: e.target.value } : s)) })}
              aria-label={`第 ${index + 1} 段內容`}
            />
          </div>
        ))}
        <button type="button" className="btn-ghost flex items-center gap-1 self-start text-sm" onClick={() => set({ sections: [...value.sections, { label: "", body: "" }] })}>
          <PlusIcon size={14} /> 加一段
        </button>
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">小撇步（一行一個）</span>
        <textarea
          className="field min-h-16 text-sm"
          value={value.tips.join("\n")}
          onChange={(e) => set({ tips: e.target.value.split("\n") })}
          aria-label="小撇步"
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">門票</span>
          <input className="field text-sm" value={value.ticketInfo} onChange={(e) => set({ ticketInfo: e.target.value })} aria-label="門票" placeholder="例如：成人 €12" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">開放時間</span>
          <input className="field text-sm" value={value.hoursInfo} onChange={(e) => set({ hoursInfo: e.target.value })} aria-label="開放時間" placeholder="例如：10:00–18:00，週一休" />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">官方網站</span>
        <input
          className="field text-sm"
          type="url"
          inputMode="url"
          value={value.website}
          onChange={(e) => set({ website: e.target.value.trim() })}
          aria-label="官方網站"
          placeholder="https://"
        />
      </label>
      <p className="text-xs text-muted">修改門票或時間時，取得日期會記為今天。</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => onDone(false)} className="btn-ghost text-sm">
          取消
        </button>
        <button type="submit" disabled={pending} className="btn-primary text-sm">
          {pending ? "儲存中…" : "儲存"}
        </button>
      </div>
    </form>
  );
}
