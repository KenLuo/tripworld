"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { AcceptOutcome } from "@/proposals/engine";

// 採用 AI 提案後，標示有變動的日子與項目。存在這個分頁的 sessionStorage，
// 重新整理仍在，關掉分頁或按「清除標示」就消失；不寫進資料庫。

export type Highlight = { itemIds: string[]; dayIds: string[]; variantIds: string[] };

const key = (tripId: string) => `tripworld:highlight:${tripId}`;
const EVENT = "tripworld:highlight";

function readRaw(tripId: string) {
  try {
    return window.sessionStorage.getItem(key(tripId));
  } catch {
    return null;
  }
}

function write(tripId: string, value: Highlight | null) {
  try {
    if (value) window.sessionStorage.setItem(key(tripId), JSON.stringify(value));
    else window.sessionStorage.removeItem(key(tripId));
  } catch {
    // 無痕模式等無法使用 sessionStorage 時，只是不標示。
  }
  window.dispatchEvent(new Event(EVENT));
}

/** 記下這次採用的變動；merge 為 true 時與先前的標示合併（例如一鍵排行程逐段採用）。 */
export function saveHighlight(tripId: string, outcome: AcceptOutcome, merge = false) {
  const previous: Highlight | null = merge ? parse(readRaw(tripId)) : null;
  const union = (a: string[] = [], b: string[]) => [...new Set([...a, ...b])];
  write(tripId, {
    itemIds: union(previous?.itemIds, outcome.changedItemIds),
    dayIds: union(previous?.dayIds, outcome.changedDayIds),
    variantIds: union(previous?.variantIds, outcome.changedVariantIds),
  });
}

export function clearHighlight(tripId: string) {
  write(tripId, null);
}

function parse(raw: string | null): Highlight | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Highlight;
    return Array.isArray(value.itemIds) && Array.isArray(value.dayIds) ? { ...value, variantIds: value.variantIds ?? [] } : null;
  } catch {
    return null;
  }
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/** 目前的標示（伺服器端與第一次繪製時為 null）。 */
export function useHighlight(tripId: string): Highlight | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(tripId),
    () => null,
  );
  return useMemo(() => parse(raw), [raw]);
}

export const daysUrl = (tripId: string, date: string) => `/trips/${tripId}/days?day=${date}`;

/** 不在每日畫面時用：記下標示，有變動到每日行程就跳到第一個有變動的日子，否則重新整理。 */
export function useAfterAccept(tripId: string) {
  const router = useRouter();
  return useCallback(
    (outcome: AcceptOutcome | undefined) => {
      if (!outcome) return;
      saveHighlight(tripId, outcome);
      if (outcome.firstDate) router.push(daysUrl(tripId, outcome.firstDate));
      else router.refresh();
    },
    [router, tripId],
  );
}
