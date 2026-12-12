import { decidingRecord, type RecordStatus } from "./record-status";

// 造訪紀錄的標記（#122），畫面共用、不碰資料庫。次數的推算在 visits.ts。

const NUMERALS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** 「二訪」「三訪」；十次以上用阿拉伯數字。一訪不顯示，回傳 null。 */
export function visitLabel(ordinal: number | undefined): string | null {
  if (!ordinal || ordinal < 2) return null;
  return ordinal <= 10 ? `${NUMERALS[ordinal]}訪` : `第 ${ordinal} 訪`;
}

/**
 * 項目上要顯示的造訪標記：擇一項目以記錄選的地點為準，否則用項目的地點。
 * visits 是「地點識別碼 → 標記」，離線存的舊資料可能沒有。
 */
export function itemVisitLabel(
  item: { place: { id: string } | null; records: readonly { status: RecordStatus | null; recordedAt: string; chosenPlaceId: string | null }[] },
  visits: Record<string, string> | undefined,
): string | null {
  if (!visits) return null;
  const chosen = decidingRecord(item.records)?.chosenPlaceId ?? [...item.records].reverse().find((r) => r.chosenPlaceId)?.chosenPlaceId;
  const placeId = chosen ?? item.place?.id;
  return (placeId && visits[placeId]) || null;
}
