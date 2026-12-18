"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ARRANGEMENT_KIND_LABEL } from "@/bookings/arrangement";
import type { TripArrangement } from "@/bookings/bookings";
import { initialDayDate, todayIn } from "@/trip/today";
import { itemVisitLabel } from "@/trip/visit-label";
import type { TravelDay, TravelItem, TravelView as TravelData } from "@/trip/travel-view";

import { CITY_JUMP_MIN_DAYS, CityJump, cityStops, stopKeyAt } from "../../../_ui/city-jump";
import { CalendarIcon, CloudIcon, NoteIcon, PinIcon, StarIcon, TicketIcon, TrainIcon } from "../../../_ui/icons";
import { LinkedText } from "../../../_ui/linked-text";
import { seasonClass, seasonName, seasonOf } from "../../../_ui/season";
import { describeArrival, mapsLink, routeLink, routeStops, shortDate, transitLegs, zonedDate, zonedDateTime } from "../../format";
import { KIND_META } from "../days/kinds";
import { groupByPeriod, type Period, PERIOD_LABELS, PERIOD_SLOT, RECORD_PERIODS, timeLabel } from "../days/periods";
import { Card } from "../places/place-cards";
import { TipSectionView } from "../tips/tip-sections";
import { AddUnplanned, AddUnplannedButton, ItemRecords, TravelStatusBadge } from "./item-records";
import { OfflineNotice } from "./offline-notice";
import { OutboxBanner, OutboxProvider, PendingUnplanned } from "./outbox-ui";
import { VisitBadge } from "./visit-badge";

// 手機閱覽頁（T17）：帶出門看的唯讀畫面。手機直式優先；旅途中一打開就是今天。
// 只用伺服器給的一份資料畫面；離線時（T18）Service Worker 給的是手機上存的那一頁，資料一樣在頁面裡。

const CARD_KINDS = new Set(["sight", "activity", "meal", "shopping"]);

const noSubscribe = () => () => {};

/** 伺服器繪製與瀏覽器接手（hydration）時為 false，之後為 true；依現在時間的內容只在之後顯示，避免兩邊對不上。 */
function useHydrated() {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

export function TravelView({ data, initialDate, journalHref }: { data: TravelData; initialDate?: string; journalHref?: string }) {
  const dates = data.days.map((d) => d.date);
  // 伺服器繪製時先顯示指定的日子或第一天，到了瀏覽器再依當地日期跳到今天，避免伺服器與手機的時間不一致。
  const [selected, setSelected] = useState(() => (initialDate && dates.includes(initialDate) ? initialDate : (dates[0] ?? null)));
  useEffect(() => {
    // 離線時拿到的是手機上存的那一頁，網址上的日子以瀏覽器的網址為準。
    // 旅途中一進來就是今天（網址上的日子多半是上次看的）；不在旅途中才依網址。
    const fromUrl = new URL(window.location.href).searchParams.get("day");
    const start = initialDayDate(dates, todayIn(data.trip.timezone), fromUrl ?? initialDate);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 今天的日期只有在瀏覽器才知道
    if (start) setSelected(start);
    // 只在第一次載入時決定。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hydrated = useHydrated();
  const day = data.days.find((d) => d.date === selected) ?? data.days[0];
  useEffect(() => {
    if (!day) return;
    const url = new URL(window.location.href);
    url.searchParams.set("day", day.date);
    window.history.replaceState(null, "", url);
  }, [day]);

  if (!day) {
    return <p className="mx-auto max-w-2xl px-4 py-10 text-muted">這趟行程還沒有排日子。</p>;
  }
  // 「今天」依現在時間，伺服器與手機可能跨過午夜而不同，只在瀏覽器接手後標示。
  const today = hydrated ? todayIn(data.trip.timezone) : null;
  const season = seasonOf(day.date, data.trip.timezone);

  return (
    <OutboxProvider data={data}>
      <div className={`${seasonClass(season)} mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pt-4 pb-16`} data-testid="travel-view">
        <OfflineNotice generatedAt={data.generatedAt} timezone={data.trip.timezone} />
        <OutboxBanner />

        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl leading-tight" data-testid="travel-trip-title">
              {data.trip.title}
            </h1>
            {data.trip.subtitle && <p className="text-sm text-muted">{data.trip.subtitle}</p>}
          </div>
          {/* 兩個連結放同一排、各帶小圖示，節省直向空間 */}
          <span className="flex shrink-0 items-center gap-3 pt-1 text-sm whitespace-nowrap" data-testid="travel-header-links">
            {data.canEdit && (
              <Link
                href={`/trips/${data.trip.id}/days?day=${day.date}`}
                className="inline-flex items-center gap-1 text-muted underline underline-offset-4 hover:text-ink"
              >
                <CalendarIcon size={15} />
                回到規劃
              </Link>
            )}
            {journalHref && data.recordsVisible && (
              <Link href={journalHref} className="inline-flex items-center gap-1 text-season-deep underline underline-offset-4">
                <NoteIcon size={15} />
                旅途回顧
              </Link>
            )}
          </span>
        </header>

        <DayStrip days={data.days} selected={day.date} today={today} timezone={data.trip.timezone} onSelect={setSelected} />

        <section className="flex flex-col gap-4" aria-label="這一天" data-testid="travel-day">
          <header className="flex flex-col gap-2 rounded-3xl bg-[linear-gradient(135deg,var(--s-soft),var(--s-bg)_70%)] p-5">
            <p className="text-sm text-season-deep">
              Day {day.number}・{day.city}第 {day.cityDay} 天・{seasonName(season)}
              {day.date === today && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-xs text-brand-ink">今天</span>}
            </p>
            <h2 className="font-display text-3xl" data-testid="travel-date">
              {shortDate(day.date)}
            </h2>
            {day.primary.title && (
              <p className="text-lg font-medium" data-testid="travel-title">
                {day.primary.title}
                {day.primary.localTitle && <span className="ml-2 text-sm font-normal text-muted">{day.primary.localTitle}</span>}
              </p>
            )}
            {day.primary.summary && <LinkedText text={day.primary.summary} className="block text-base whitespace-pre-line text-ink/80" />}
            {day.weather && (
              <p className="flex flex-wrap items-center gap-x-2 text-base text-ink/80">
                <CloudIcon size={16} />
                {Math.round(day.weather.highC)}° / {Math.round(day.weather.lowC)}°・降雨 {day.weather.rainProbability}%
                <span className="w-full text-sm text-muted">
                  資料來源：{day.weather.provider}，取得於 {zonedDate(day.weather.fetchedAt, data.trip.timezone)}
                </span>
              </p>
            )}
          </header>

          <Items key={day.id} items={day.primary.items} data={data} primaryId={day.primary.id ?? undefined} />

          {day.alternates.map((alt) => (
            <details key={alt.id} className="rounded-3xl border border-line bg-card p-4" data-testid="travel-alternate">
              <summary className="cursor-pointer font-medium">
                {alt.label}
                {alt.condition && <span className="ml-2 text-sm font-normal text-muted">適用：{alt.condition}</span>}
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                {alt.title && <p className="font-medium">{alt.title}</p>}
                {alt.summary && <LinkedText text={alt.summary} className="block text-sm whitespace-pre-line text-ink/80" />}
                {alt.items.length > 0 && <Items items={alt.items} data={data} />}
              </div>
            </details>
          ))}
        </section>

        {data.arrangements.length > 0 && <Arrangements list={data.arrangements} />}

        {data.tips.length > 0 && (
          <section className="flex flex-col gap-2" aria-label="行程資訊" data-testid="travel-tips">
            <h2 className="text-sm font-semibold text-season-deep">行程資訊</h2>
            {data.tips.map((tip) => (
              <details key={tip.id} className="rounded-3xl border border-line bg-card p-4">
                <summary className="cursor-pointer font-medium">
                  {tip.title}
                  {tip.localTitle && <span className="ml-2 text-sm font-normal text-muted">{tip.localTitle}</span>}
                </summary>
                <div className="mt-3">
                  <TipSectionView section={tip} />
                </div>
              </details>
            ))}
          </section>
        )}

        <p className="text-center text-sm text-muted" data-testid="travel-updated">
          資料更新於 {zonedDateTime(data.generatedAt, data.trip.timezone)}（當地時間）
        </p>
      </div>
    </OutboxProvider>
  );
}

function DayStrip({
  days,
  selected,
  today,
  timezone,
  onSelect,
}: {
  days: TravelDay[];
  selected: string;
  today: string | null;
  timezone: string;
  onSelect: (date: string) => void;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selected]);
  const stops = days.length >= CITY_JUMP_MIN_DAYS ? cityStops(days, (d) => d.city, (d) => d.date) : [];
  const currentStop = stopKeyAt(
    stops,
    days.findIndex((d) => d.date === selected),
  );
  return (
    <nav aria-label="選擇日期" className="sticky top-14 z-10 -mx-4 bg-paper/95 px-4 py-2 backdrop-blur">
      <CityJump stops={stops} currentKey={currentStop} onJump={onSelect} className="mb-2" />
      {/* 長行程只列目前城市的日子並換行，整列都看得到；短行程維持橫向捲動。 */}
      <ol className={`flex gap-2 pb-1 ${stops.length ? "flex-wrap" : "overflow-x-auto"}`}>
        {days.map((d, index) => {
          if (stops.length && stopKeyAt(stops, index) !== currentStop) return null;
          const current = d.date === selected;
          return (
            <li key={d.id} className={`${seasonClass(seasonOf(d.date, timezone))} shrink-0`}>
              <button
                type="button"
                ref={current ? ref : undefined}
                onClick={() => onSelect(d.date)}
                aria-current={current ? "date" : undefined}
                data-testid="travel-day-tab"
                className={`flex flex-col rounded-2xl px-3 py-1.5 text-left ${current ? "bg-season-soft text-season-deep" : "bg-card"}`}
              >
                <span className="text-sm text-muted">
                  Day {d.number}
                  {d.date === today && "・今天"}
                </span>
                <span className="text-base font-medium whitespace-nowrap">{shortDate(d.date)}</span>
                {!stops.length && <span className="text-sm text-muted">{d.city}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * 一個版本的項目依時段分組。`primaryId` 是主行程的版本：可以記錄的成員在每個時段標題旁有「補記」，
 * 補記的項目歸在那個時段（#124）；空的時段也列出。
 */
function Items({ items, data, primaryId }: { items: TravelItem[]; data: TravelData; primaryId?: string }) {
  const [adding, setAdding] = useState<Period | null>(null);
  const recordTo = data.canRecord ? primaryId : undefined;
  if (items.length === 0 && !recordTo) {
    return <p className="rounded-3xl border border-dashed border-line p-5 text-center text-sm text-muted">這天沒有安排項目。</p>;
  }
  const groups = groupByPeriod(items, recordTo ? RECORD_PERIODS : []);
  // 依畫面上的順序把有地點的項目串成 Google 地圖路線。
  const stops = routeStops(groups.flatMap((group) => group.items.map((item) => item.place)));
  const route = routeLink(stops);
  return (
    <div className="flex flex-col gap-4">
      {route && (
        // 看路線與大眾運輸放同一行；多站時大眾運輸是下拉選單逐段列出（Google 地圖的多站路線不支援大眾運輸）。
        <div className="relative flex items-center gap-2">
          <a
            href={route}
            target="_blank"
            rel="noreferrer"
            data-testid="travel-route"
            className="flex min-h-11 min-w-0 items-center gap-2 rounded-full bg-season-soft px-3.5 py-2 text-base font-medium whitespace-nowrap text-season-deep"
          >
            <PinIcon size={16} className="shrink-0" />
            {stops.length === 2 ? "在 Google 地圖看大眾運輸路線" : `地圖看路線（${stops.length} 站）`}
          </a>
          {stops.length > 2 && (
            <details data-testid="travel-transit-legs" className="group shrink-0">
              <summary
                aria-label={`大眾運輸，分 ${stops.length - 1} 段`}
                className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-full bg-season-soft px-3.5 py-2 text-base font-medium whitespace-nowrap text-season-deep [&::-webkit-details-marker]:hidden"
              >
                <TrainIcon size={16} className="shrink-0" />
                大眾運輸
                <span aria-hidden className="text-xs transition-transform group-open:rotate-180">
                  ▾
                </span>
              </summary>
              <ol className="absolute inset-x-0 top-full z-20 mt-2 flex flex-col rounded-2xl border border-line bg-card px-4 py-2 shadow-soft">
                <li className="pb-1 text-xs text-muted">分段搭大眾運輸（{stops.length - 1} 段），點一段直接開 Google 地圖</li>
                {transitLegs(stops).map((leg, index) => (
                  <li key={`${leg.from.id}-${leg.to.id}-${index}`}>
                    <a
                      href={leg.href}
                      target="_blank"
                      rel="noreferrer"
                      data-testid="travel-transit-leg"
                      className="flex min-h-11 items-center text-sm text-ink underline decoration-line underline-offset-4"
                    >
                      {leg.from.name} → {leg.to.name}
                    </a>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
      {groups.map((group) => {
        const label = PERIOD_LABELS[group.period];
        const slot = group.period === "anytime" ? null : PERIOD_SLOT[group.period];
        return (
          <div key={group.period} className="flex flex-col gap-2" data-testid="travel-period" data-period={group.period}>
            <div className="flex min-h-11 items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-wide text-season-deep">{label}</h3>
              {recordTo && slot && (
                <AddUnplannedButton periodLabel={label} open={adding === group.period} onToggle={() => setAdding(adding === group.period ? null : group.period)} />
              )}
            </div>
            {recordTo && slot && adding === group.period && (
              <AddUnplanned
                variantId={recordTo}
                tripId={data.trip.id}
                canAssist={data.canAssist}
                time={{ type: "slot", slot }}
                periodLabel={label}
                onClose={() => setAdding(null)}
              />
            )}
            {group.items.length > 0 && (
              <ul className="flex flex-col gap-2">
                {group.items.map((item) => (
                  <ItemCard key={item.id} item={item} data={data} />
                ))}
              </ul>
            )}
            {recordTo && <PendingUnplanned variantId={recordTo} period={group.period} />}
          </div>
        );
      })}
      {/* 沒有時段的補記（舊版排進佇列的）：沒有「未定時段」分組時放在最後。 */}
      {recordTo && !groups.some((g) => g.period === "anytime") && <PendingUnplanned variantId={recordTo} period="anytime" />}
    </div>
  );
}

function ItemCard({ item, data }: { item: TravelItem; data: TravelData }) {
  const [open, setOpen] = useState(false);
  const meta = KIND_META[item.kind];
  const time = timeLabel(item.time, true);
  const arrival = describeArrival(item.arrival, data.lines);
  const card = item.place && CARD_KINDS.has(item.kind) ? data.placeCards[item.place.id] : undefined;

  return (
    <li className={`flex flex-col gap-2 rounded-2xl border bg-card p-3.5 shadow-soft ${item.isKey ? "border-season-accent" : "border-line"}`} data-testid="travel-item">
      <div className="flex gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-season-soft text-season-deep" title={meta.label}>
          <meta.Icon size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2">
            {time && <span className="text-base font-semibold text-season-deep tabular-nums">{time}</span>}
            <span className="text-lg font-medium [overflow-wrap:anywhere]" data-testid="travel-item-title">
              {item.title}
            </span>
            {item.isKey && (
              <span className="inline-flex items-center gap-0.5 text-sm text-season-deep">
                <StarIcon size={14} filled /> 重點
              </span>
            )}
            <TravelStatusBadge item={item} />
            <VisitBadge label={itemVisitLabel(item, data.visits)} />
          </p>
          {item.place && (
            <p className="mt-0.5 flex min-w-0 items-center gap-1 text-base text-muted">
              <PinIcon size={14} className="shrink-0" />
              <a href={mapsLink(item.place)} target="_blank" rel="noreferrer" className="truncate underline decoration-line underline-offset-2" title="在地圖 App 開啟">
                {item.place.name}
                {item.place.localName && item.place.localName !== item.place.name && `・${item.place.localName}`}
              </a>
            </p>
          )}
          {item.choices.length > 1 && (
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-base">
              <span className="text-muted">{item.choices.length === 2 ? "二擇一" : `${item.choices.length} 選 1`}</span>
              {item.choices.map((choice) => (
                <a key={choice.id} href={mapsLink(choice)} target="_blank" rel="noreferrer" className="rounded-full bg-season-bg px-2.5 py-0.5 text-season-deep">
                  {choice.name}
                </a>
              ))}
            </p>
          )}
          {item.description && <LinkedText text={item.description} className="mt-1 block text-base whitespace-pre-line text-ink/80" />}
          {arrival && (
            <p className="mt-1.5 flex items-start gap-1 text-sm text-muted">
              <TrainIcon size={14} className="mt-px shrink-0" />
              <LinkedText text={arrival} />
            </p>
          )}
          {item.booking && <BookingLine booking={item.booking} />}
          {card && (
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              className="mt-1 min-h-11 text-base text-season-deep underline underline-offset-2"
              aria-label={`${open ? "收起" : "看"}「${card.name}」的景點卡`}
            >
              {open ? "收起景點卡" : "景點卡"}
            </button>
          )}
        </div>
      </div>
      {card && open && <Card tripId={data.trip.id} place={card} canEdit={false} />}
      <ItemRecords tripId={data.trip.id} timezone={data.trip.timezone} item={item} canRecord={data.canRecord} photosEnabled={data.photosEnabled} canAssist={data.canAssist} />
    </li>
  );
}

/** 項目對應的訂位：時間、班次、確認碼（看不到的欄位伺服器不會給）。 */
function BookingLine({ booking }: { booking: TripArrangement }) {
  const parts = [
    [booking.carrier, booking.number].filter(Boolean).join(" "),
    [booking.from, booking.to].filter(Boolean).join(" → "),
    booking.startTime && (booking.endTime ? `${booking.startTime}–${booking.endTime}` : booking.startTime),
  ].filter(Boolean);
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 rounded-xl bg-paper px-2.5 py-1.5 text-sm" data-testid="travel-booking">
      <TicketIcon size={14} className="shrink-0 text-season-deep" />
      {parts.length > 0 && <span>{parts.join("・")}</span>}
      {booking.confirmationCode && (
        <span>
          確認碼 <span className="font-semibold tracking-wide">{booking.confirmationCode}</span>
        </span>
      )}
    </p>
  );
}

function Arrangements({ list }: { list: TripArrangement[] }) {
  return (
    <details className="rounded-3xl border border-line bg-card p-4" data-testid="travel-arrangements">
      <summary className="cursor-pointer font-medium">已確定的安排（{list.length}）</summary>
      <ul className="mt-3 flex flex-col gap-2 text-base">
        {list.map((a) => (
          <li key={a.id} className="flex flex-col gap-0.5 rounded-2xl bg-paper p-3">
            <span className="text-sm text-muted">
              {ARRANGEMENT_KIND_LABEL[a.kind]}・{shortDate(a.startDate)}
              {a.startTime && ` ${a.startTime}`}
              {a.endDate && a.endDate !== a.startDate && ` – ${shortDate(a.endDate)}`}
              {a.endTime && ` ${a.endTime}`}
            </span>
            <span className="font-medium">{a.title}</span>
            {(a.from || a.to) && <span className="text-ink/80">{[a.from, a.to].filter(Boolean).join(" → ")}</span>}
            {a.address && <span className="text-ink/80">{a.address}</span>}
            {a.confirmationCode && (
              <span>
                確認碼 <span className="font-semibold tracking-wide">{a.confirmationCode}</span>
              </span>
            )}
            {a.note && <LinkedText text={a.note} className="block text-sm whitespace-pre-line text-muted" />}
          </li>
        ))}
      </ul>
    </details>
  );
}

