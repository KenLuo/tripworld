// 項目的旅途記錄狀態（里程碑三 T25），畫面共用、不碰資料庫。
// 多人各自記錄時，以最後一筆有狀態的記錄為準；只有短文的記錄不改變狀態。

export type RecordStatus = "as_planned" | "changed" | "skipped" | "unplanned";

export type StatusRecord = { status: RecordStatus | null; recordedAt: string };

/** 依記錄時刻排列（同一時刻保持原順序），取最後一筆有狀態的；沒有時回傳 null。 */
export function itemStatus(records: readonly StatusRecord[]): RecordStatus | null {
  const sorted = records
    .map((record, index) => ({ record, index }))
    .sort((a, b) => a.record.recordedAt.localeCompare(b.record.recordedAt) || a.index - b.index);
  for (let i = sorted.length - 1; i >= 0; i--) {
    const status = sorted[i].record.status;
    if (status) return status;
  }
  return null;
}

export const RECORD_STATUS_LABELS: Record<RecordStatus, string> = {
  as_planned: "照計畫",
  changed: "有變動",
  skipped: "跳過",
  unplanned: "計畫外",
};
