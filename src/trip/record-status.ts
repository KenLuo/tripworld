// 項目的旅途記錄狀態（里程碑三 T25），畫面共用、不碰資料庫。
// 多人各自記錄時，以最後一筆有狀態的記錄為準；只有短文的記錄不改變狀態。

export type RecordStatus = "as_planned" | "changed" | "skipped" | "unplanned";

export type StatusRecord = { status: RecordStatus | null; recordedAt: string };

/** 決定項目狀態的那一筆：依記錄時刻排列（同一時刻保持原順序），最後一筆有狀態的；沒有時回傳 null。 */
export function decidingRecord<T extends StatusRecord>(records: readonly T[]): T | null {
  const sorted = records
    .map((record, index) => ({ record, index }))
    .sort((a, b) => a.record.recordedAt.localeCompare(b.record.recordedAt) || a.index - b.index);
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].record.status) return sorted[i].record;
  }
  return null;
}

export function itemStatus(records: readonly StatusRecord[]): RecordStatus | null {
  return decidingRecord(records)?.status ?? null;
}

/** 打卡按鈕判斷用的記錄：本人的、尚未送出的、或是否還有短文與照片要保留。 */
export type ToggleRecord = StatusRecord & {
  id: string;
  /** 本人記的（含尚未送出的）。 */
  own: boolean;
  /** 還在手機上的待送佇列裡，尚未送出。 */
  pending: boolean;
  /** 同一筆記錄還有短文或照片。 */
  hasContent: boolean;
};

/** 再按一下目前的狀態時要做的事：取消尚未送出的、刪除整筆、或只清掉狀態（保留短文與照片）。 */
export type StatusUndo = { action: "cancel" | "remove" | "clear"; recordId: string };

/**
 * 打卡按鈕（#63）：目前狀態就是按下的狀態、而且是本人記的，再按一下就撤回那一筆；
 * 其他情況（不同狀態、或是別人記的）回傳 null，照常新增一筆。
 */
export function statusUndo(records: readonly ToggleRecord[], pressed: RecordStatus): StatusUndo | null {
  const deciding = decidingRecord(records);
  if (!deciding || deciding.status !== pressed || !deciding.own) return null;
  if (deciding.pending) return { action: "cancel", recordId: deciding.id };
  return { action: deciding.hasContent ? "clear" : "remove", recordId: deciding.id };
}

export const RECORD_STATUS_LABELS: Record<RecordStatus, string> = {
  as_planned: "照計畫",
  changed: "有變動",
  skipped: "跳過",
  unplanned: "計畫外",
};
