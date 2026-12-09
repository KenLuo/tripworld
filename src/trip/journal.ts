import { itemStatus, type RecordStatus } from "./record-status";

// 計畫與實際對照（里程碑三 T29）：整趟的統計，畫面共用、不碰資料庫。
// 項目的狀態以最後一筆有狀態的記錄為準（record-status.ts）。

type JournalRecord = { status: RecordStatus | null; recordedAt: string; note: string | null; photos: readonly unknown[] };
type JournalItem = { kind: string; records: readonly JournalRecord[] };
type JournalDay = { primary: { items: readonly JournalItem[] }; alternates: readonly { items: readonly JournalItem[] }[] };

export type JournalStats = Record<RecordStatus, number> & {
  /** 主行程上還沒有狀態的項目（提醒不算）。 */
  unrecorded: number;
  notes: number;
  photos: number;
};

export function journalStats(days: readonly JournalDay[]): JournalStats {
  const stats: JournalStats = { as_planned: 0, changed: 0, skipped: 0, unplanned: 0, unrecorded: 0, notes: 0, photos: 0 };
  for (const day of days) {
    const variants = [{ items: day.primary.items, primary: true }, ...day.alternates.map((v) => ({ items: v.items, primary: false }))];
    for (const variant of variants) {
      for (const item of variant.items) {
        const status = itemStatus(item.records);
        if (status) stats[status] += 1;
        else if (variant.primary && item.kind !== "note") stats.unrecorded += 1;
        for (const record of item.records) {
          if (record.note) stats.notes += 1;
          stats.photos += record.photos.length;
        }
      }
    }
  }
  return stats;
}

