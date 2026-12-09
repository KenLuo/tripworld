"use client";

import { useEffect } from "react";

// 註冊 Service Worker（T18：離線）。只在正式建置啟用，開發時的程式檔會一直變動。
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}

// 登出時清掉手機上存的行程頁面，換人使用同一支手機也看不到。
export async function clearOfflineData() {
  if (!("caches" in window)) return;
  for (const name of await caches.keys()) {
    if (name.startsWith("tripworld-")) await caches.delete(name);
  }
}
