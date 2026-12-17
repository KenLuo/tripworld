"use client";

import Link from "next/link";
import { useState } from "react";

import { journalStats } from "@/trip/journal";
import { itemStatus, RECORD_STATUS_LABELS, type RecordStatus } from "@/trip/record-status";
import type { TravelItem, TravelView } from "@/trip/travel-view";
import { itemVisitLabel } from "@/trip/visit-label";

import { LinkedText } from "../../../_ui/linked-text";
import { seasonClass, seasonOf } from "../../../_ui/season";
import { shortDate } from "../../format";
import { timeLabel } from "../days/periods";
import { StatusBadge } from "../view/item-records";
import { VisitBadge } from "../view/visit-badge";

// 旅途回顧（里程碑三 T29）：整趟的計畫與實際對照與統計，依日期瀏覽所有短文與照片。
// 成員（/trips/[tripId]/journal）與訪客（/s/[slug]/journal）共用；訪客看得到什麼由伺服器依分享設定過濾。

const VISITED: ReadonlySet<RecordStatus> = new Set(["as_planned", "changed", "unplanned"]);

const STAT_LABELS = [
  ["as_planned", RECORD_STATUS_LABELS.as_planned],
  ["changed", RECORD_STATUS_LABELS.changed],
  ["skipped", RECORD_STATUS_LABELS.skipped],
  ["unplanned", RECORD_STATUS_LABELS.unplanned],
  ["unrecorded", "未記錄"],
  ["notes", "短文"],
  ["photos", "照片"],
] as const;

export function JournalView({ data, backHref }: { data: TravelView; backHref: string }) {
  const [onlyRecorded, setOnlyRecorded] = useState(false);
  const stats = journalStats(data.days);
  const season = seasonOf(data.days[0]?.date ?? data.trip.startDate, data.trip.timezone);

  return (
    <div className={`${seasonClass(season)} mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-4 pb-16`} data-testid="journal">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-season-deep">旅途回顧</p>
          <h1 className="font-display text-2xl leading-tight">{data.trip.title}</h1>
        </div>
        <Link href={backHref} className="shrink-0 text-sm text-muted underline underline-offset-4 hover:text-ink">
          回到行程
        </Link>
      </header>

      <section aria-label="整趟統計" className="grid grid-cols-4 gap-2 rounded-3xl bg-[linear-gradient(135deg,var(--s-soft),var(--s-bg)_70%)] p-4" data-testid="journal-stats">
        {STAT_LABELS.map(([key, label]) => (
          <p key={key} className="flex flex-col items-center gap-0.5 text-center" data-testid={`stat-${key}`}>
            <span className="font-display text-2xl tabular-nums">{stats[key]}</span>
            <span className="text-xs text-muted">{label}</span>
          </p>
        ))}
      </section>

      <label className="flex items-center gap-2 self-start text-sm">
        <input type="checkbox" checked={onlyRecorded} onChange={(event) => setOnlyRecorded(event.target.checked)} />
        只看有記錄的項目
      </label>

      {data.days.map((day) => {
        const planned = day.primary.items.filter((item) => item.kind !== "note");
        // 改走備案時，備案上的記錄也列出（標示「備案」）。
        const fromAlternates = day.alternates.flatMap((alt) => alt.items.filter((item) => item.records.length > 0).map((item) => ({ item, alternate: alt.label })));
        const rows = [...planned.map((item) => ({ item, alternate: null as string | null })), ...fromAlternates].filter(
          ({ item }) => !onlyRecorded || item.records.length > 0,
        );
        if (onlyRecorded && rows.length === 0) return null;
        return (
          <section key={day.id} className="flex flex-col gap-2" aria-label={shortDate(day.date)} data-testid="journal-day">
            <h2 className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-xl">{shortDate(day.date)}</span>
              <span className="text-sm text-muted">
                Day {day.number}・{day.city}
                {day.primary.title && `・${day.primary.title}`}
              </span>
            </h2>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">這天沒有安排項目。</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {rows.map(({ item, alternate }) => (
                  <JournalItem key={item.id} item={item} alternate={alternate} timezone={data.trip.timezone} visits={data.visits} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function JournalItem({
  item,
  alternate,
  timezone,
  visits,
}: {
  item: TravelItem;
  alternate: string | null;
  timezone: string;
  visits: Record<string, string> | undefined;
}) {
  const time = timeLabel(item.time, true);
  const chosen = (id: string | null) => item.choices.find((c) => c.id === id)?.name;
  const photos = item.records.flatMap((record) => record.photos);
  return (
    <li className="flex flex-col gap-1.5 rounded-2xl border border-line bg-card p-3" data-testid="journal-item">
      <p className="flex flex-wrap items-baseline gap-x-2">
        {time && <span className="text-sm font-semibold text-season-deep tabular-nums">{time}</span>}
        <span className="font-medium">{item.title}</span>
        {alternate && <span className="text-xs text-muted">{alternate}</span>}
        {item.records.some((record) => record.status) ? (
          <StatusBadge records={item.records} />
        ) : (
          <span className="rounded-full bg-paper px-2 py-0.5 text-xs text-muted" data-testid="record-status">
            未記錄
          </span>
        )}
        {/* 造訪紀錄（#122）：這趟去了、而且以前的行程也去過時才標示 */}
        {VISITED.has(itemStatus(item.records) ?? "skipped") && <VisitBadge label={itemVisitLabel(item, visits)} />}
      </p>
      {item.records
        .filter((record) => record.note || record.chosenPlaceId)
        .map((record) => (
          <p key={record.id} className="text-sm whitespace-pre-line text-ink/90" data-testid="journal-note">
            <span className="text-muted">
              {record.recorderName ?? "已離開的成員"}
              {chosen(record.chosenPlaceId) && `・去了${chosen(record.chosenPlaceId)}`}
              {record.note && "："}
            </span>
            {record.note && <LinkedText text={record.note} />}
            <span className="ml-1.5 text-xs text-muted tabular-nums">{recordTime(record.recordedAt, timezone)}</span>
          </p>
        ))}
      {photos.length > 0 && (
        <ul className="grid grid-cols-4 gap-1" aria-label="照片">
          {photos.map((photo) => (
            <li key={photo.id} data-testid="journal-photo">
              <a href={photo.url} target="_blank" rel="noreferrer" aria-label="看大圖">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.thumbUrl} alt="旅途照片" loading="lazy" className="aspect-square w-full rounded-lg bg-paper object-cover" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function recordTime(iso: string, timezone: string) {
  return new Intl.DateTimeFormat("zh-TW", { timeZone: timezone, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(
    new Date(iso),
  );
}
