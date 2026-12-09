"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { readExifTakenAt, shrinkForUpload } from "@/photos/client";

import type { TripRecord } from "@/trip/read";
import { itemStatus, RECORD_STATUS_LABELS, type RecordStatus } from "@/trip/record-status";
import type { TravelItem } from "@/trip/travel-view";

import { KIND_META } from "../days/kinds";
import { addRecordAction, addUnplannedAction, removePhotoAction, removeRecordAction, updateRecordAction, type UnplannedInput } from "./record-actions";

// 旅途記錄（里程碑三 T26）：閱覽頁項目上的打卡、擇一的實際選擇、短文，以及補記計畫外的項目。
// 單手操作：狀態按一下就送出。記錄識別碼在手機端產生，重送不會重複。
// 目前需要連線（離線記錄是 T28）。

const STATUS_STYLE: Record<RecordStatus, string> = {
  as_planned: "bg-season-soft text-season-deep",
  changed: "bg-brand/15 text-ink",
  skipped: "bg-paper text-muted line-through",
  unplanned: "bg-season-bg text-season-deep",
};

const OFFLINE_MESSAGE = "目前沒有網路，記錄沒有送出；連上網路後再試一次";

type Result = { error?: string; message?: string };

/** 送出寫入；斷線等例外轉成可顯示的訊息。 */
function useSubmit() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const submit = (work: () => Promise<Result>, onDone?: () => void) => {
    setError(null);
    start(async () => {
      try {
        const result = await work();
        if (result.error) setError(result.error);
        else onDone?.();
      } catch {
        setError(navigator.onLine ? "送出失敗，請再試一次" : OFFLINE_MESSAGE);
      }
    });
  };
  return { pending, error, submit };
}

export function StatusBadge({ records }: { records: TripRecord[] }) {
  const status = itemStatus(records);
  if (!status) return null;
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[status]}`} data-testid="record-status">
      {RECORD_STATUS_LABELS[status]}
    </span>
  );
}

function recordTime(iso: string, timezone: string) {
  return new Intl.DateTimeFormat("zh-TW", { timeZone: timezone, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(
    new Date(iso),
  );
}

export function ItemRecords({
  tripId,
  timezone,
  item,
  canRecord,
  photosEnabled = false,
}: {
  tripId: string;
  timezone: string;
  item: TravelItem;
  canRecord: boolean;
  photosEnabled?: boolean;
}) {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const { pending, error, submit } = useSubmit();
  const recordable = canRecord && item.kind !== "note";
  if (!recordable && item.records.length === 0) return null;

  const send = (input: { status?: "as_planned" | "changed" | "skipped"; chosenPlaceId?: string; note?: string }, onDone?: () => void) =>
    submit(() => addRecordAction(tripId, item.id, { ...input, id: crypto.randomUUID(), recordedAt: new Date().toISOString() }), onDone);
  const choiceName = (id: string | null) => item.choices.find((c) => c.id === id)?.name;

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-2" data-testid="item-records">
      {item.records.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {item.records.map((record) => (
            <RecordLine key={record.id} tripId={tripId} timezone={timezone} record={record} chosen={choiceName(record.chosenPlaceId)} />
          ))}
        </ul>
      )}

      {recordable && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="打卡">
            {(["as_planned", "changed", "skipped"] as const).map((status) => (
              <button
                key={status}
                type="button"
                disabled={pending}
                onClick={() => send({ status })}
                className="min-h-11 rounded-full border border-line bg-paper px-4 text-sm font-medium active:bg-season-soft disabled:opacity-50"
              >
                {RECORD_STATUS_LABELS[status]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setWriting(!writing)}
              aria-expanded={writing}
              className="min-h-11 rounded-full px-3 text-sm text-season-deep underline underline-offset-2"
            >
              寫短文
            </button>
            {photosEnabled && <AddPhotos tripId={tripId} itemId={item.id} />}
          </div>
          {item.choices.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="實際去了哪裡">
              <span className="text-muted">實際去了</span>
              {item.choices.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  disabled={pending}
                  onClick={() => send({ status: "as_planned", chosenPlaceId: choice.id })}
                  className="min-h-11 rounded-full bg-season-bg px-4 text-season-deep disabled:opacity-50"
                >
                  {choice.name}
                </button>
              ))}
            </div>
          )}
          {writing && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!note.trim()) return;
                send({ note: note.trim() }, () => {
                  setNote("");
                  setWriting(false);
                });
              }}
            >
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="這裡發生了什麼？"
                aria-label="短文"
                className="field"
              />
              <button type="submit" disabled={pending || !note.trim()} className="btn-primary min-h-11 self-end">
                送出短文
              </button>
            </form>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function RecordLine({ tripId, timezone, record, chosen }: { tripId: string; timezone: string; record: TripRecord; chosen?: string }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(record.note ?? "");
  const { pending, error, submit } = useSubmit();
  return (
    <li className="flex flex-col gap-1 rounded-xl bg-paper px-2.5 py-1.5 text-sm" data-testid="record-line">
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
        <span className="font-medium text-ink">{record.recorderName ?? "已離開的成員"}</span>
        {record.status && <span className={`rounded-full px-2 py-0.5 ${STATUS_STYLE[record.status]}`}>{RECORD_STATUS_LABELS[record.status]}</span>}
        {chosen && <span>去了{chosen}</span>}
        <span className="tabular-nums">{recordTime(record.recordedAt, timezone)}</span>
        {record.canEdit && !editing && (
          <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-2">
            修改
          </button>
        )}
        {record.canDelete && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (confirm("刪除這筆記錄？")) submit(() => removeRecordAction(tripId, record.id));
            }}
            className="underline underline-offset-2"
          >
            刪除
          </button>
        )}
      </p>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit(() => updateRecordAction(tripId, record.id, { note: note.trim() || null }), () => setEditing(false));
          }}
        >
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={2000} aria-label="修改短文" className="field" />
          <span className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="btn-ghost min-h-11">
              取消
            </button>
            <button type="submit" disabled={pending} className="btn-primary min-h-11">
              儲存
            </button>
          </span>
        </form>
      ) : (
        record.note && <p className="whitespace-pre-line text-ink/90">{record.note}</p>
      )}
      {record.photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-1.5" aria-label="照片">
          {record.photos.map((photo) => (
            <li key={photo.id} className="relative" data-testid="record-photo">
              <a href={photo.url} target="_blank" rel="noreferrer" aria-label="看大圖">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.thumbUrl} alt="旅途照片" loading="lazy" className="aspect-square w-full rounded-lg bg-card object-cover" />
              </a>
              {photo.canDelete && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (confirm("刪除這張照片？")) submit(() => removePhotoAction(tripId, photo.id));
                  }}
                  aria-label="刪除照片"
                  className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-ink/60 text-sm text-paper"
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * 加照片（T27）：可一次選多張，依序縮小、上傳；同一批放在同一筆記錄。
 * 用路由處理器上傳（Server Action 的大小上限 1 MB），完成後重新取得頁面資料。
 */
function AddPhotos({ tripId, itemId }: { tripId: string; itemId: string }) {
  const router = useRouter();
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: File[]) {
    setError(null);
    let recordId: string | undefined;
    try {
      for (const [index, file] of files.entries()) {
        setProgress(`上傳中 ${index + 1}/${files.length}`);
        const takenLocal = file.type === "image/jpeg" ? readExifTakenAt(await file.slice(0, 256 * 1024).arrayBuffer()) : undefined;
        const form = new FormData();
        form.set("file", await shrinkForUpload(file), "photo.jpg");
        form.set("itemId", itemId);
        if (recordId) form.set("recordId", recordId);
        if (takenLocal) form.set("takenLocal", takenLocal);
        const response = await fetch(`/api/trips/${tripId}/photos`, { method: "POST", body: form });
        const result = (await response.json().catch(() => ({}))) as { recordId?: string; error?: string };
        if (!response.ok || !result.recordId) throw new Error(result.error ?? "上傳失敗，請再試一次");
        recordId = result.recordId;
      }
    } catch (err) {
      setError(navigator.onLine ? (err instanceof Error ? err.message : "上傳失敗，請再試一次") : OFFLINE_MESSAGE);
    } finally {
      setProgress(null);
      if (recordId) router.refresh();
    }
  }

  return (
    <>
      <label className={`flex min-h-11 cursor-pointer items-center rounded-full px-3 text-sm text-season-deep underline underline-offset-2 ${progress ? "pointer-events-none opacity-50" : ""}`}>
        {progress ?? "加照片"}
        <input
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="加照片"
          disabled={!!progress}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length) void upload(files);
          }}
        />
      </label>
      {error && (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}

const UNPLANNED_KINDS = ["meal", "sight", "shopping", "activity", "transit", "free"] as const;

/** 每天最下方：補記計畫外的項目（加在主行程的最後）。 */
export function AddUnplanned({ tripId, variantId }: { tripId: string; variantId: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<UnplannedInput["kind"]>("meal");
  const [note, setNote] = useState("");
  const { pending, error, submit } = useSubmit();
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-11 rounded-3xl border border-dashed border-line px-4 text-sm text-season-deep"
        data-testid="add-unplanned"
      >
        ＋ 補記計畫外的項目
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-4"
      aria-label="補記計畫外的項目"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim()) return;
        submit(
          () =>
            addUnplannedAction(tripId, {
              variantId,
              kind,
              title: title.trim(),
              record: { id: crypto.randomUUID(), recordedAt: new Date().toISOString(), note: note.trim() || undefined },
            }),
          () => {
            setTitle("");
            setNote("");
            setOpen(false);
          },
        );
      }}
    >
      <h3 className="font-medium">補記計畫外的項目</h3>
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="例如：路邊的蛋塔店" aria-label="名稱" className="field" />
      <select value={kind} onChange={(event) => setKind(event.target.value as UnplannedInput["kind"])} aria-label="類型" className="field">
        {UNPLANNED_KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_META[k].label}
          </option>
        ))}
      </select>
      <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={2000} placeholder="短文（可不填）" aria-label="短文" className="field" />
      <span className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost min-h-11">
          取消
        </button>
        <button type="submit" disabled={pending || !title.trim()} className="btn-primary min-h-11">
          補記
        </button>
      </span>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
