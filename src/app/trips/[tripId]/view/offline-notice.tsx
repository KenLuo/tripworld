"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

import { zonedDateTime } from "../../format";

// 離線提示（T18）：沒有網路時說明畫面是哪個時間存下的資料；網路恢復時自動更新，
// 並請 Service Worker 重新存一份最新的頁面。

const STALE_MS = 2 * 60 * 1000;

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function OfflineNotice({ generatedAt, timezone }: { generatedAt: string; timezone: string }) {
  const router = useRouter();
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );

  // 有網路但畫面是存下的舊資料（例如剛恢復連線，或網路太慢時先給了存的那一份）：重新取得。
  useEffect(() => {
    if (!online) return;
    if (Date.now() - new Date(generatedAt).getTime() < STALE_MS) return;
    router.refresh();
    navigator.serviceWorker?.controller?.postMessage({ type: "refresh-page", url: window.location.pathname });
  }, [online, generatedAt, router]);

  if (online) return null;
  return (
    <p role="status" className="rounded-2xl border border-line bg-card px-4 py-3 text-sm" data-testid="travel-offline">
      目前沒有網路，顯示的是 當地時間 {zonedDateTime(generatedAt, timezone)} 存下的資料。恢復連線後會自動更新。
    </p>
  );
}
