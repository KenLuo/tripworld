"use client";

import { useState, useTransition } from "react";

import { enqueue, forgetSent, removeEntry } from "@/offline/outbox";
import { readExifTakenAt, shrinkForUpload } from "@/photos/client";
import type { RecordAssistDraft } from "@/ai/record-assist";
import type { ItemTime } from "@/db/json-types";
import type { UnplannedInput } from "@/trip/record-input";

import type { TripRecord } from "@/trip/read";
import {
  itemStatus,
  RECORD_STATUS_LABELS,
  type RecordStatus,
  type StatusRecord,
  statusUndo,
  type ToggleRecord,
} from "@/trip/record-status";
import type { TravelItem } from "@/trip/travel-view";

import { CameraIcon, NoteIcon } from "../../../_ui/icons";
import { LinkedText } from "../../../_ui/linked-text";
import { zonedMonthDayTime } from "../../format";
import { KIND_META } from "../days/kinds";
import { PendingRecordLines, pendingStatusRecords, usePendingRecords, useOutboxView } from "./outbox-ui";
import {
  applyRecordAssistAction,
  fillAssistCardAction,
  removePhotoAction,
  removeRecordAction,
  removeUnplannedItemAction,
  updateRecordAction,
} from "./record-actions";
import { AssistButton, AssistReview } from "./record-assist";
import { RECORD_ACTION } from "./styles";

// 旅途記錄（里程碑三 T26）：閱覽頁項目上的打卡、擇一的實際選擇、短文，以及補記計畫外的項目。
// 單手操作：狀態按一下就送出。記錄識別碼在手機端產生，重送不會重複。
// 新增（打卡、短文、照片、補記）一律先放進手機上的待送佇列再送出，沒有網路也能記（T28，src/offline/outbox.ts）；
// 修改與刪除已送出的記錄仍要有網路。

const STATUS_STYLE: Record<RecordStatus, string> = {
  as_planned: "bg-season-soft text-season-deep",
  changed: "bg-brand/15 text-ink",
  skipped: "bg-paper text-muted line-through",
  unplanned: "bg-season-bg text-season-deep",
};

/** 打卡列上「短文」「照片」的共用樣式：圖示加短字，與打卡按鈕同高同寬。 */
const RECORD_TOOL = "flex min-h-11 items-center justify-center gap-1 rounded-full border px-1 text-sm whitespace-nowrap text-season-deep";

const OFFLINE_MESSAGE = "目前沒有網路；修改與刪除要連上網路才能做";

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

export function StatusBadge({ records }: { records: StatusRecord[] }) {
  const status = itemStatus(records);
  if (!status) return null;
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-sm ${STATUS_STYLE[status]}`} data-testid="record-status">
      {RECORD_STATUS_LABELS[status]}
    </span>
  );
}

/** 閱覽頁的項目狀態：含自己尚未送出的打卡。 */
export function TravelStatusBadge({ item }: { item: TravelItem }) {
  const pending = usePendingRecords(item.id);
  return <StatusBadge records={[...item.records, ...pendingStatusRecords(pending)]} />;
}

/** 放進待送佇列；手機的儲存空間寫入失敗時回傳可顯示的訊息。 */
function useEnqueue() {
  const outbox = useOutboxView();
  const [error, setError] = useState<string | null>(null);
  const put = async (entry: Parameters<typeof enqueue>[2]) => {
    setError(null);
    if (!outbox?.userId) return false;
    try {
      await enqueue(outbox.tripId, outbox.userId, entry);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法存到手機上，請再試一次");
      return false;
    }
  };
  return { put, error };
}

export function ItemRecords({
  tripId,
  timezone,
  item,
  canRecord,
  photosEnabled = false,
  canAssist = false,
}: {
  tripId: string;
  timezone: string;
  item: TravelItem;
  canRecord: boolean;
  photosEnabled?: boolean;
  /** 可以用「AI 整理」補上說明與景點卡（#122）：要能用 AI 也能修改行程。 */
  canAssist?: boolean;
}) {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<RecordAssistDraft | null>(null);
  const [assisted, setAssisted] = useState<string | null>(null);
  const { put, error: enqueueError } = useEnqueue();
  const { pending: undoing, error: undoError, submit } = useSubmit();
  const error = enqueueError ?? undoError;
  const pendingRecords = usePendingRecords(item.id);
  const recordable = canRecord && item.kind !== "note";
  if (!recordable && item.records.length === 0 && pendingRecords.length === 0) return null;

  // 打卡按鈕可以取消（#63）：目前狀態是自己按的那一個，再按一下就撤回。
  const toggleRecords: ToggleRecord[] = [
    ...item.records.map((r) => ({
      id: r.id,
      status: r.status,
      recordedAt: r.recordedAt,
      own: r.canEdit,
      pending: false,
      hasContent: !!r.note || r.photos.length > 0,
    })),
    ...pendingRecords
      .filter((e) => e.state === "pending")
      .map((e) => ({
        id: e.id,
        status: e.record.status ?? null,
        recordedAt: e.record.recordedAt,
        own: true,
        pending: !e.sentAlready,
        hasContent: !!e.record.note,
      })),
  ];
  const current = itemStatus(toggleRecords);
  // 補記的計畫外項目可以整個刪掉（#124）：上面每一筆記錄都要是自己能刪的（本人記的，或擁有者）。
  const removable = item.records.some((r) => r.status === "unplanned") && item.records.every((r) => r.canDelete);
  const press = (status: "as_planned" | "changed" | "skipped") => {
    const undo = statusUndo(toggleRecords, status);
    if (!undo) return send({ status });
    if (undo.action === "cancel") return void removeEntry(undo.recordId);
    submit(
      () => (undo.action === "remove" ? removeRecordAction(tripId, undo.recordId) : updateRecordAction(tripId, undo.recordId, { status: null })),
      () => forgetSent(new Set([undo.recordId])),
    );
  };

  const send =(input: { status?: "as_planned" | "changed" | "skipped"; chosenPlaceId?: string; note?: string }, onDone?: () => void) =>
    void put({ kind: "record", itemId: item.id, record: { ...input, id: crypto.randomUUID(), recordedAt: new Date().toISOString() } }).then(
      (ok) => ok && onDone?.(),
    );
  const choiceName = (id?: string | null) => item.choices.find((c) => c.id === id)?.name;

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-2" data-testid="item-records">
      {item.records.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {item.records.map((record) => (
            <RecordLine key={record.id} tripId={tripId} timezone={timezone} record={record} chosen={choiceName(record.chosenPlaceId)} />
          ))}
        </ul>
      )}
      <PendingRecordLines itemId={item.id} choiceName={choiceName} />

      {recordable && (
        <>
          {/* 打卡、短文、照片排成一排（#97）：手機寬度也放得下，短文與照片用圖示加短字。 */}
          <div className={`grid gap-1.5 ${photosEnabled ? "grid-cols-5" : "grid-cols-4"}`} role="group" aria-label="打卡" data-testid="record-actions">
            {(["as_planned", "changed", "skipped"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => press(status)}
                disabled={undoing}
                aria-pressed={current === status}
                className={`min-h-11 rounded-full border px-1 text-sm font-medium whitespace-nowrap disabled:opacity-50 ${
                  current === status ? "border-season-deep bg-season-soft text-season-deep" : "border-line bg-paper active:bg-season-soft"
                }`}
              >
                {RECORD_STATUS_LABELS[status]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setWriting(!writing)}
              aria-expanded={writing}
              aria-label="寫短文"
              className={`${RECORD_TOOL} ${writing ? "border-season-deep bg-season-soft" : "border-line bg-paper"}`}
            >
              <NoteIcon size={16} className="shrink-0" />
              短文
            </button>
            {photosEnabled && <AddPhotos itemId={item.id} />}
          </div>
          {item.choices.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="實際去了哪裡">
              <span className="text-muted">實際去了</span>
              {item.choices.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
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
              <span className="flex flex-wrap items-center justify-end gap-2">
                {canAssist && item.kind !== "lodging" && item.kind !== "flight" && item.kind !== "transit" && (
                  <AssistButton tripId={tripId} target={{ itemId: item.id }} text={note} onDraft={(d) => {
                      setAssisted(null);
                      setDraft(d);
                    }} />
                )}
                <button type="submit" disabled={!note.trim()} className="btn-primary min-h-11">
                  送出短文
                </button>
              </span>
            </form>
          )}
          {draft && (
            <div className="flex flex-col gap-2">
              <AssistReview draft={draft} onChange={setDraft} />
              <span className="flex justify-end gap-2">
                <button type="button" onClick={() => setDraft(null)} className="btn-ghost min-h-11">
                  不用
                </button>
                <button
                  type="button"
                  disabled={undoing}
                  className="btn-primary min-h-11"
                  onClick={() =>
                    submit(
                      () => applyRecordAssistAction(tripId, item.id, { placeId: draft.placeId, description: draft.description, card: draft.card }),
                      () => {
                        setDraft(null);
                        setAssisted("已補上 AI 整理的說明與景點卡");
                      },
                    )
                  }
                >
                  確認補上
                </button>
              </span>
              <p className="text-xs text-muted">短文照你寫的另外送出，AI 不會改寫。</p>
            </div>
          )}
          {assisted && (
            <p role="status" className="text-sm text-season-deep">
              {assisted}
            </p>
          )}
          {removable && (
            <span className="flex justify-end">
              <button
                type="button"
                disabled={undoing}
                onClick={() => {
                  if (confirm(`刪除補記的「${item.title}」？上面的記錄與照片會一起刪除。`)) submit(() => removeUnplannedItemAction(tripId, item.id));
                }}
                className={`${RECORD_ACTION} disabled:opacity-50`}
                data-testid="remove-unplanned"
              >
                刪除這個補記
              </button>
            </span>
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
    <li className="flex flex-col gap-1 rounded-xl bg-paper px-3 py-2 text-base" data-testid="record-line">
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span className="font-medium text-ink">{record.recorderName ?? "已離開的成員"}</span>
        {record.status && <span className={`rounded-full px-2 py-0.5 ${STATUS_STYLE[record.status]}`}>{RECORD_STATUS_LABELS[record.status]}</span>}
        {chosen && <span>去了{chosen}</span>}
        <span className="tabular-nums">{zonedMonthDayTime(record.recordedAt, timezone)}</span>
        {record.canEdit && !editing && (
          <button type="button" onClick={() => setEditing(true)} className={RECORD_ACTION}>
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
            className={RECORD_ACTION}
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
        record.note && <LinkedText text={record.note} className="block whitespace-pre-line text-ink/90" />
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
                  className="absolute top-1 right-1 flex h-10 w-10 items-center justify-center rounded-full bg-ink/60 text-lg text-paper"
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * 加照片（T27）：可一次選多張，在手機上縮小後依序放進待送佇列（T28），同一批放在同一筆記錄。
 * 實際上傳由佇列經路由處理器送出（Server Action 的大小上限 1 MB），沒有網路時等連上再送。
 */
function AddPhotos({ itemId }: { itemId: string }) {
  const { put, error } = useEnqueue();
  const [progress, setProgress] = useState<string | null>(null);

  async function add(files: File[]) {
    const recordId = crypto.randomUUID();
    try {
      for (const [index, file] of files.entries()) {
        setProgress(`${index + 1}/${files.length}`);
        const takenLocal = file.type === "image/jpeg" ? readExifTakenAt(await file.slice(0, 256 * 1024).arrayBuffer()) : undefined;
        const blob = await shrinkForUpload(file);
        if (!(await put({ kind: "photo", id: crypto.randomUUID(), itemId, recordId, blob, takenLocal }))) break;
      }
    } finally {
      setProgress(null);
    }
  }

  return (
    <>
      <label className={`${RECORD_TOOL} cursor-pointer border-line bg-paper ${progress ? "pointer-events-none opacity-50" : ""}`}>
        <CameraIcon size={16} className="shrink-0" />
        {progress ?? "照片"}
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
            if (files.length) void add(files);
          }}
        />
      </label>
      {error && (
        <p role="alert" className="col-span-full text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}

const UNPLANNED_KINDS = ["meal", "sight", "shopping", "activity", "transit", "free"] as const;

/** 時段標題旁的「補記」按鈕（#124）：按下後在這個時段下方打開補記表單。 */
export function AddUnplannedButton({ periodLabel, open, onToggle }: { periodLabel: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={`在${periodLabel}補記計畫外的項目`}
      className={`min-h-11 rounded-full border border-dashed px-3.5 text-sm whitespace-nowrap text-season-deep ${open ? "border-season-deep bg-season-soft" : "border-line"}`}
      data-testid="add-unplanned"
    >
      ＋ 補記
    </button>
  );
}

/** 補記計畫外的項目（加在主行程的最後，時段為按下補記的那個時段，#124）。 */
export function AddUnplanned({
  variantId,
  tripId,
  canAssist = false,
  time,
  periodLabel,
  onClose,
}: {
  variantId: string;
  tripId?: string;
  canAssist?: boolean;
  time?: ItemTime;
  periodLabel?: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<UnplannedInput["kind"]>("meal");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<RecordAssistDraft | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const { put, error: enqueueError } = useEnqueue();
  const error = enqueueError ?? cardError;
  return (
    <form
      className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-4"
      aria-label="補記計畫外的項目"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim()) return;
        const assist = draft;
        setCardError(null);
        void put({
          kind: "unplanned",
          variantId,
          itemKind: kind,
          title: title.trim(),
          // AI 整理後確認的地點與說明（#122）；短文照使用者寫的送出。
          ...(assist?.placeId ? { placeId: assist.placeId } : {}),
          ...(assist?.description.trim() ? { description: assist.description.trim() } : {}),
          ...(time ? { time } : {}),
          record: { id: crypto.randomUUID(), recordedAt: new Date().toISOString(), note: note.trim() || undefined },
        }).then(async (ok) => {
          if (!ok) return;
          setTitle("");
          setNote("");
          setDraft(null);
          // 景點卡只補空白欄位；項目已放進待送佇列，景點卡失敗不影響補記（表單留著顯示原因）。
          if (tripId && assist?.placeId && (assist.card.blurb || assist.card.area || assist.card.website)) {
            const result = await fillAssistCardAction(tripId, assist.placeId, assist.card).catch(() => ({ error: "景點卡沒有補上，請連上網路後到景點卡修改" }));
            if (result.error) return setCardError(result.error);
          }
          onClose();
        });
      }}
    >
      <h3 className="font-medium">補記計畫外的項目{periodLabel && `（${periodLabel}）`}</h3>
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="例如：路邊的蛋塔店" aria-label="名稱" className="field" />
      <select value={kind} onChange={(event) => setKind(event.target.value as UnplannedInput["kind"])} aria-label="類型" className="field">
        {UNPLANNED_KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_META[k].label}
          </option>
        ))}
      </select>
      <textarea
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={3}
        maxLength={2000}
        placeholder={canAssist ? "短文或網址（可不填；按「AI 整理」補上說明與景點卡）" : "短文（可不填）"}
        aria-label="短文"
        className="field"
      />
      {draft && <AssistReview draft={draft} onChange={setDraft} />}
      <span className="flex flex-wrap items-center justify-end gap-2">
        {canAssist && tripId && (
          <AssistButton
            tripId={tripId}
            target={{ variantId, title: title.trim() || undefined }}
            text={note.trim() || title.trim()}
            onDraft={(d) => {
              setDraft(d);
              setTitle(d.title);
              setKind(d.kind);
            }}
          />
        )}
        <button type="button" onClick={onClose} className="btn-ghost min-h-11">
          取消
        </button>
        <button type="submit" disabled={!title.trim()} className="btn-primary min-h-11">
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
