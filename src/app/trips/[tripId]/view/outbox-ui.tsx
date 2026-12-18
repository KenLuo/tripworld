"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, use, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { BLOCKED_MESSAGES } from "@/offline/outbox-rules";
import {
  flushOutbox,
  forgetSent,
  onEnqueued,
  type OutboxEntry,
  outboxServerSnapshot,
  outboxSnapshot,
  type PhotoEntry,
  type RecordEntry,
  removeEntry,
  subscribeOutbox,
  type UnplannedEntry,
} from "@/offline/outbox";
import { RECORD_STATUS_LABELS, type StatusRecord } from "@/trip/record-status";
import type { TravelView } from "@/trip/travel-view";

import { LinkedText } from "../../../_ui/linked-text";
import { KIND_META } from "../days/kinds";
import { type Period, periodOf } from "../days/periods";
import { RECORD_ACTION } from "./styles";

// 離線記錄（里程碑三 T28）在閱覽頁的部分：自動送出、待送提示、每個項目上「尚未送出」的記錄與照片。

const RETRY_MS = 30_000;

type OutboxView = {
  tripId: string;
  userId: string | null;
  /** 這位使用者在這趟行程、畫面資料還沒有的待送項目。 */
  entries: (OutboxEntry & { sentAlready: boolean })[];
};

const OutboxContext = createContext<OutboxView | null>(null);

function useOutboxState() {
  return useSyncExternalStore(subscribeOutbox, outboxSnapshot, outboxServerSnapshot);
}

/** 畫面資料已有的記錄、照片識別碼（送出後畫面更新了，就不再顯示「尚未送出」）。 */
function serverIdsOf(data: TravelView) {
  const ids = new Set<string>();
  for (const day of data.days) {
    for (const variant of [day.primary, ...day.alternates]) {
      for (const item of variant.items) {
        for (const record of item.records) {
          ids.add(record.id);
          for (const photo of record.photos) ids.add(photo.id);
        }
      }
    }
  }
  return ids;
}

export function OutboxProvider({ data, children }: { data: TravelView; children: ReactNode }) {
  const router = useRouter();
  const state = useOutboxState();
  const userId = data.viewerId;
  const tripId = data.trip.id;
  const serverIds = useMemo(() => serverIdsOf(data), [data]);

  useEffect(() => forgetSent(serverIds), [serverIds]);

  // 打開頁面、加了新的、恢復連線、回到這個 App 時送出；伺服器暫時有問題時每 30 秒再試。
  useEffect(() => {
    if (!userId || !data.canRecord) return;
    const flush = () => {
      void flushOutbox(userId).then((sent) => {
        if (sent > 0) router.refresh();
      });
    };
    const visible = () => document.visibilityState === "visible" && flush();
    flush();
    const offEnqueued = onEnqueued(flush);
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => outboxSnapshot().blocked === "server" && flush(), RETRY_MS);
    return () => {
      offEnqueued();
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
    };
  }, [userId, data.canRecord, router]);

  const value = useMemo<OutboxView>(() => {
    const mine = (e: OutboxEntry) => e.tripId === tripId && e.userId === userId && !serverIds.has(e.id);
    return {
      tripId,
      userId,
      entries: [
        ...state.entries.filter(mine).map((e) => ({ ...e, sentAlready: false })),
        ...state.sent.filter(mine).map((e) => ({ ...e, sentAlready: true })),
      ],
    };
  }, [state.entries, state.sent, tripId, userId, serverIds]);

  return <OutboxContext value={value}>{children}</OutboxContext>;
}

export function useOutboxView() {
  return use(OutboxContext);
}

/** 頁面上方的待送提示：幾筆尚未送出、為什麼還沒送、立即送出。 */
export function OutboxBanner() {
  const view = useOutboxView();
  const state = useOutboxState();
  const router = useRouter();
  if (!view?.userId) return null;
  const pending = view.entries.filter((e) => !e.sentAlready && e.state === "pending").length;
  const failed = view.entries.filter((e) => e.state === "failed").length;
  if (!pending && !failed) return null;
  const userId = view.userId;
  return (
    <div role="status" className="flex flex-col gap-1.5 rounded-2xl border border-line bg-card px-4 py-3 text-sm" data-testid="outbox-banner">
      {pending > 0 && (
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="font-medium">{pending} 筆記錄尚未送出</span>
            <span className="text-muted">
              {state.sending ? "・送出中…" : state.blocked ? `・${BLOCKED_MESSAGES[state.blocked]}` : ""}
            </span>
          </span>
          {!state.sending && (
            <button
              type="button"
              onClick={() => void flushOutbox(userId).then((sent) => sent > 0 && router.refresh())}
              className="min-h-9 rounded-full bg-season-soft px-3 text-season-deep"
            >
              立即送出
            </button>
          )}
        </p>
      )}
      {failed > 0 && <p className="text-danger">{failed} 筆無法送出，原因標在各項目上；可以刪除後重新記錄。</p>}
    </div>
  );
}

function EntryState({ entry }: { entry: OutboxView["entries"][number] }) {
  if (entry.sentAlready) return <span className="text-muted">已送出</span>;
  if (entry.state === "failed") {
    return (
      <>
        <span className="text-danger">無法送出：{entry.error}</span>
        <button type="button" onClick={() => void removeEntry(entry.id)} className={RECORD_ACTION}>
          刪除
        </button>
      </>
    );
  }
  return (
    <>
      <span className="rounded-full bg-brand/15 px-2 py-0.5 text-ink">尚未送出</span>
      <button
        type="button"
        onClick={() => {
          if (confirm("取消這筆尚未送出的記錄？")) void removeEntry(entry.id);
        }}
        className={RECORD_ACTION}
      >
        取消
      </button>
    </>
  );
}

/** 某個項目尚未送出的打卡、短文（有狀態的算進項目狀態）。 */
export function usePendingRecords(itemId: string) {
  const view = useOutboxView();
  return (view?.entries ?? []).filter((e): e is RecordEntry & { sentAlready: boolean } => e.kind === "record" && e.itemId === itemId);
}

export function pendingStatusRecords(entries: RecordEntry[]): StatusRecord[] {
  return entries.filter((e) => e.state === "pending").map((e) => ({ status: e.record.status ?? null, recordedAt: e.record.recordedAt }));
}

export function PendingRecordLines({ itemId, choiceName }: { itemId: string; choiceName: (id?: string) => string | undefined }) {
  const records = usePendingRecords(itemId);
  const view = useOutboxView();
  const photos = (view?.entries ?? []).filter((e): e is PhotoEntry & { sentAlready: boolean } => e.kind === "photo" && e.itemId === itemId);
  if (!records.length && !photos.length) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {records.map((entry) => {
        const chosen = choiceName(entry.record.chosenPlaceId);
        return (
          <li key={entry.id} className="flex flex-col gap-1 rounded-xl border border-dashed border-line px-3 py-2 text-base" data-testid="pending-record">
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
              <span className="font-medium text-ink">我</span>
              {entry.record.status && <span>{RECORD_STATUS_LABELS[entry.record.status]}</span>}
              {chosen && <span>去了{chosen}</span>}
              <EntryState entry={entry} />
            </p>
            {entry.record.note && <LinkedText text={entry.record.note} className="block whitespace-pre-line text-ink/90" />}
          </li>
        );
      })}
      {photos.length > 0 && (
        <li className="flex flex-col gap-1 rounded-xl border border-dashed border-line px-2.5 py-1.5 text-sm">
          <ul className="grid grid-cols-3 gap-1.5" aria-label="尚未送出的照片">
            {photos.map((entry) => (
              <PendingPhoto key={entry.id} entry={entry} />
            ))}
          </ul>
        </li>
      )}
    </ul>
  );
}

function PendingPhoto({ entry }: { entry: PhotoEntry & { sentAlready: boolean } }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(entry.blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 網址要在瀏覽器建立並在卸載時釋放
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [entry.blob]);
  return (
    <li className="flex flex-col gap-1" data-testid="pending-photo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="尚未送出的照片" className="aspect-square w-full rounded-lg bg-card object-cover opacity-80" />}
      <span className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
        <EntryState entry={entry} />
      </span>
    </li>
  );
}

/** 某一天某個時段尚未送出的計畫外項目（送出後才會成為行程上的項目）。 */
export function PendingUnplanned({ variantId, period }: { variantId: string; period: Period }) {
  const view = useOutboxView();
  const entries = (view?.entries ?? []).filter(
    (e): e is UnplannedEntry & { sentAlready: boolean } => e.kind === "unplanned" && e.variantId === variantId && periodOf(e.time) === period,
  );
  if (!entries.length) return null;
  return (
    <ul className="flex flex-col gap-2">
      {entries.map((entry) => {
        const meta = KIND_META[entry.itemKind];
        return (
          <li key={entry.id} className="flex flex-col gap-1 rounded-2xl border border-dashed border-line bg-card p-3.5" data-testid="pending-unplanned">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">{entry.title}</span>
              <span className="text-sm text-muted">{meta.label}・計畫外</span>
            </p>
            {entry.record.note && <LinkedText text={entry.record.note} className="block whitespace-pre-line text-ink/90" />}
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
              <EntryState entry={entry} />
            </p>
          </li>
        );
      })}
    </ul>
  );
}
