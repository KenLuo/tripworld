// 離線記錄的待送佇列（里程碑三 T28）。只在瀏覽器執行。
//
// 打卡、短文、補記計畫外的項目、照片一律先寫進手機的 IndexedDB，再依序送出；
// 沒有網路時留在佇列，畫面顯示「尚未送出」，恢復連線或重新打開時自動再送。
// - 識別碼（記錄、照片）在手機端產生，送到一半斷線而重送也不會重複（伺服器依識別碼判斷）。
// - 送到固定的路由（/api/trips/[tripId]/records、/photos），不用 Server Action：部署後 Action 的識別碼會變。
// - 被伺服器拒絕（規則、權限）的留在佇列標示原因，由使用者刪除；網路或伺服器暫時的錯誤稍後再送。
// - 每筆記下是誰記的；只送目前登入者的，換人登入不會把前一位的記錄算到自己身上。
// - 只支援新增；修改、刪除已送出的記錄仍要有網路。

import type { ItemTime } from "@/db/json-types";

import { classifyResponse } from "./outbox-rules";

export const PHOTO_QUEUE_LIMIT = 50;

type RecordFields = {
  id: string;
  recordedAt: string;
  status?: "as_planned" | "changed" | "skipped";
  chosenPlaceId?: string;
  note?: string;
};

type Base = {
  /** 記錄或照片的識別碼。 */
  id: string;
  tripId: string;
  userId: string;
  /** 排隊順序。 */
  seq: number;
  /** failed：伺服器拒絕，不會再送。 */
  state: "pending" | "failed";
  error?: string;
};

export type RecordEntry = Base & { kind: "record"; itemId: string; record: RecordFields };
export type UnplannedEntry = Base & {
  kind: "unplanned";
  variantId: string;
  itemKind: "sight" | "meal" | "shopping" | "activity" | "transit" | "free";
  title: string;
  /** AI 整理後確認的地點與說明（#122）。 */
  placeId?: string;
  description?: string;
  /** 補記時選的時段（#124）。 */
  time?: ItemTime;
  record: Omit<RecordFields, "status" | "chosenPlaceId">;
};
export type PhotoEntry = Base & { kind: "photo"; itemId: string; recordId: string; blob: Blob; takenLocal?: string };
export type OutboxEntry = RecordEntry | UnplannedEntry | PhotoEntry;
type NewEntry =
  | Omit<RecordEntry, keyof Base>
  | Omit<UnplannedEntry, keyof Base>
  | Omit<PhotoEntry, Exclude<keyof Base, "id">>;

/** 暫停送出的原因：沒有網路、登入過期、伺服器暫時有問題。 */
export type Blocked = "offline" | "login" | "server" | null;

export type OutboxState = {
  entries: OutboxEntry[];
  /** 這次開啟頁面後已送出、畫面資料可能還沒更新的（避免更新前一閃而逝）。 */
  sent: OutboxEntry[];
  blocked: Blocked;
  sending: boolean;
  loaded: boolean;
};

const DB_NAME = "tripworld-outbox";
const STORE = "entries";
const ENQUEUED = "tripworld-outbox-enqueued";

let state: OutboxState = { entries: [], sent: [], blocked: null, sending: false, loaded: false };
const listeners = new Set<() => void>();
const EMPTY: OutboxState = { entries: [], sent: [], blocked: null, sending: false, loaded: false };

function setState(next: Partial<OutboxState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function subscribeOutbox(listener: () => void) {
  listeners.add(listener);
  if (!state.loaded) void reload();
  return () => listeners.delete(listener);
}
export const outboxSnapshot = () => state;
export const outboxServerSnapshot = () => EMPTY;

// ---------- IndexedDB ----------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("無法寫入手機的儲存空間"));
    });
  } finally {
    db.close();
  }
}

async function reload() {
  const all = ((await withStore<OutboxEntry[]>("readonly", (s) => s.getAll() as IDBRequest<OutboxEntry[]>)) ?? []).sort((a, b) => a.seq - b.seq);
  setState({ entries: all, loaded: true });
}

let lastSeq = 0;
function nextSeq() {
  lastSeq = Math.max(Date.now() * 1000, lastSeq + 1);
  return lastSeq;
}

/** 放進佇列並通知送出。照片超過佇列上限時丟出可顯示的錯誤。 */
export async function enqueue(tripId: string, userId: string, entry: NewEntry) {
  if (!state.loaded) await reload();
  if (entry.kind === "photo") {
    const queued = state.entries.filter((e) => e.kind === "photo" && e.tripId === tripId).length;
    if (queued >= PHOTO_QUEUE_LIMIT) throw new Error(`尚未送出的照片已有 ${PHOTO_QUEUE_LIMIT} 張，請連上網路送出後再加`);
  }
  const id = entry.kind === "photo" ? entry.id : entry.record.id;
  const full = { ...entry, id, tripId, userId, seq: nextSeq(), state: "pending" } as OutboxEntry;
  await withStore("readwrite", (s) => s.put(full));
  setState({ entries: [...state.entries, full] });
  window.dispatchEvent(new Event(ENQUEUED));
}

export async function removeEntry(id: string) {
  await withStore("readwrite", (s) => s.delete(id));
  setState({ entries: state.entries.filter((e) => e.id !== id) });
}

/** 登出時清空（含其他人的）。 */
export async function clearOutbox() {
  if (!("indexedDB" in window)) return;
  await withStore("readwrite", (s) => s.clear());
  setState({ entries: [], sent: [] });
}

/** 手機上還沒送出的筆數（登出前確認用）。 */
export async function outboxCount() {
  if (!("indexedDB" in window)) return 0;
  return (await withStore<number>("readonly", (s) => s.count())) ?? 0;
}

/** 畫面資料已包含的就不必再顯示。 */
export function forgetSent(ids: Set<string>) {
  const sent = state.sent.filter((e) => !ids.has(e.id));
  if (sent.length !== state.sent.length) setState({ sent });
}

export function onEnqueued(listener: () => void) {
  window.addEventListener(ENQUEUED, listener);
  return () => window.removeEventListener(ENQUEUED, listener);
}

// ---------- 送出 ----------

async function send(entry: OutboxEntry): Promise<Response> {
  if (entry.kind === "photo") {
    const form = new FormData();
    form.set("file", entry.blob, "photo.jpg");
    form.set("itemId", entry.itemId);
    form.set("recordId", entry.recordId);
    form.set("photoId", entry.id);
    if (entry.takenLocal) form.set("takenLocal", entry.takenLocal);
    return fetch(`/api/trips/${entry.tripId}/photos`, { method: "POST", body: form });
  }
  const body =
    entry.kind === "record"
      ? { type: "record", itemId: entry.itemId, record: entry.record }
      : {
          type: "unplanned",
          variantId: entry.variantId,
          kind: entry.itemKind,
          title: entry.title,
          ...(entry.placeId ? { placeId: entry.placeId } : {}),
          ...(entry.description ? { description: entry.description } : {}),
          ...(entry.time ? { time: entry.time } : {}),
          record: entry.record,
        };
  return fetch(`/api/trips/${entry.tripId}/records`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

let running: Promise<number> | null = null;
let again = false;

/**
 * 依序送出這位使用者的待送記錄，回傳這次送出幾筆。同時只會有一輪；
 * 送出中又被呼叫時，這一輪結束後再跑一輪（期間新加的也會送到）。
 */
export function flushOutbox(userId: string): Promise<number> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let total = 0;
    try {
      do {
        again = false;
        total += await flushOnce(userId);
      } while (again && state.blocked === null);
    } finally {
      running = null;
      setState({ sending: false });
    }
    return total;
  })();
  return running;
}

async function flushOnce(userId: string) {
  if (!state.loaded) await reload();
  let sent = 0;
  const queue = state.entries.filter((e) => e.userId === userId && e.state === "pending");
  if (!queue.length) {
    setState({ blocked: null });
    return 0;
  }
  setState({ sending: true, blocked: null });
  for (const entry of queue) {
    // 送出前被使用者取消的就跳過。
    if (!state.entries.some((e) => e.id === entry.id)) continue;
    let response: Response;
    try {
      response = await send(entry);
    } catch {
      setState({ blocked: navigator.onLine ? "server" : "offline" });
      return sent;
    }
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    const outcome = classifyResponse(response.status, body.error);
    if (outcome.kind === "retry") {
      setState({ blocked: outcome.blocked });
      return sent;
    }
    if (outcome.kind === "done") {
      await withStore("readwrite", (s) => s.delete(entry.id));
      setState({ entries: state.entries.filter((e) => e.id !== entry.id), sent: [...state.sent, entry] });
      sent += 1;
    } else {
      const failed = { ...entry, state: "failed" as const, error: outcome.error };
      await withStore("readwrite", (s) => s.put(failed));
      setState({ entries: state.entries.map((e) => (e.id === entry.id ? failed : e)) });
    }
  }
  return sent;
}
