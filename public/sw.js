// TripWorld 的 Service Worker（里程碑二 T18：離線）。
// 只讓「帶出門看」的手機閱覽頁（含訪客的分享頁）與行程列表在沒有網路時仍能打開，唯讀。
//
// - 閱覽頁與行程列表（網頁）：先連網，連不上或太慢才用手機上存的那一份。
//   存的是整頁，整趟行程的資料就在頁面裡（getTravelView 的那一份），切換日期不需要網路。
// - 網站程式與樣式（/_next/static/）：檔名含雜湊、內容不會變，存過就直接用。
// - 景點示意圖（T23，存在 R2，網址含限時簽章）：依路徑（不含簽章）存，存過就直接用；
//   存閱覽頁時一併把頁面上的示意圖縮圖存下來，離線打開景點卡也看得到。
// - 旅途照片（里程碑三 T27，同樣在 R2）：縮圖與示意圖一樣存；大圖看過才存。
// - 其他請求一律照常連網，不經過快取（登入、Server Action、API、地圖等）。
// - 登出時由頁面清除這裡存的所有資料（見 sign-out-button.tsx）。

const PAGES = "tripworld-pages-v1";
const STATIC = "tripworld-static-v1";
const IMAGES = "tripworld-images-v1";
const KNOWN = [PAGES, STATIC, IMAGES];
const STATIC_LIMIT = 300;
const IMAGES_LIMIT = 400;
const ILLUSTRATION_URL = /https:\/\/[a-z0-9.-]+\.r2\.cloudflarestorage\.com\/[^"'\s\\<>]+-thumb\.webp\?[^"'\s\\<>]+/gi;
const NETWORK_TIMEOUT_MS = 6000;

// 成員的閱覽頁與訪客的分享頁（T19）。
const VIEW_PATH = /^\/(trips\/[0-9a-f-]{36}\/view|s\/[A-Za-z0-9_-]{16,64})\/?$/i;
const LIST_PATH = /^\/trips\/?$/;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("tripworld-") && !KNOWN.includes(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (isIllustration(url)) {
    event.respondWith(imageCacheFirst(request, url));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    if (VIEW_PATH.test(url.pathname) || LIST_PATH.test(url.pathname)) {
      event.respondWith(pageNetworkFirst(event, request, url));
    } else {
      event.respondWith(navigateWithFallback(request));
    }
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticCacheFirst(request));
  }
});

// 存放的鍵只看路徑（不含 ?day= 這類查詢字串），同一頁只存一份。
function pageKey(url) {
  return new URL(url.pathname.replace(/\/$/, "") || "/", url.origin).href;
}

function cacheablePage(response) {
  if (!response || !response.ok || response.redirected || response.type !== "basic") return false;
  return (response.headers.get("content-type") || "").includes("text/html");
}

async function savePage(url, response) {
  const html = VIEW_PATH.test(url.pathname) ? await response.clone().text() : "";
  const cache = await caches.open(PAGES);
  await cache.put(pageKey(url), response);
  if (html) await saveIllustrations(html);
}

function isIllustration(url) {
  return url.protocol === "https:" && url.hostname.endsWith(".r2.cloudflarestorage.com") && (url.pathname.includes("/illustrations/") || url.pathname.includes("/photos/"));
}

// 簽章每次不同，存放的鍵只看路徑。圖的內容不會變（檔名含亂數），存過就直接用。
function imageKey(url) {
  return url.origin + url.pathname;
}

async function imageCacheFirst(request, url) {
  const cache = await caches.open(IMAGES);
  const cached = await cache.match(imageKey(url));
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === "opaque") await putImage(cache, url, response.clone());
  return response;
}

async function putImage(cache, url, response) {
  await cache.put(imageKey(url), response);
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - IMAGES_LIMIT))) await cache.delete(old);
}

// 頁面資料裡的網址可能經過 HTML 或 JSON 跳脫。
async function saveIllustrations(html) {
  const text = html.replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
  const urls = [...new Set(text.match(ILLUSTRATION_URL) || [])].slice(0, 150);
  if (urls.length === 0) return;
  const cache = await caches.open(IMAGES);
  for (const href of urls) {
    const url = new URL(href);
    if (await cache.match(imageKey(url))) continue;
    try {
      const response = await fetch(href, { mode: "no-cors", credentials: "omit" });
      if (response.ok || response.type === "opaque") await putImage(cache, url, response);
    } catch {
      // 沒網路或逾時：下次再存。
    }
  }
}

async function pageNetworkFirst(event, request, url) {
  const network = fetch(request).then(async (response) => {
    if (cacheablePage(response)) await savePage(url, response.clone());
    return response;
  });
  // 網路回應之後仍要把頁面存好，不受下面逾時影響。
  event.waitUntil(network.catch(() => undefined));

  const cached = await caches.match(pageKey(url), { cacheName: PAGES });
  if (!cached) {
    try {
      return await network;
    } catch {
      return offlinePage();
    }
  }
  // 有存過的那一份：網路太慢（旅途中常見）就先給存的那一份。
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS));
  try {
    const response = await Promise.race([network, timeout]);
    return response || cached;
  } catch {
    return cached;
  }
}

async function navigateWithFallback(request) {
  try {
    return await fetch(request);
  } catch {
    return offlinePage();
  }
}

async function staticCacheFirst(request) {
  const cache = await caches.open(STATIC);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - STATIC_LIMIT))) await cache.delete(old);
  }
  return response;
}

// 頁面通知連線恢復時，重新取得這一頁並更新存的那一份。
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "refresh-page" || typeof data.url !== "string") return;
  const url = new URL(data.url, self.location.origin);
  if (url.origin !== self.location.origin || !VIEW_PATH.test(url.pathname)) return;
  event.waitUntil(
    fetch(url.href, { credentials: "same-origin", headers: { accept: "text/html" } })
      .then((response) => (cacheablePage(response) ? savePage(url, response) : undefined))
      .catch(() => undefined),
  );
});

// 沒有網路、這一頁也沒存過：列出手機上存著的行程。
async function offlinePage() {
  const cache = await caches.open(PAGES);
  const links = [];
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (!VIEW_PATH.test(url.pathname)) continue;
    const response = await cache.match(request);
    const html = response ? await response.text() : "";
    const title = (html.match(/data-testid="travel-trip-title"[^>]*>([^<]*)</) || [])[1] || "行程";
    links.push(`<li><a href="${url.pathname}">${escapeHtml(decodeEntities(title))}</a></li>`);
  }
  const list = links.length
    ? `<p>手機上存著這些行程，沒有網路也能看：</p><ul>${links.join("")}</ul>`
    : "<p>手機上還沒有存行程。有網路時打開一次「帶出門看」，之後沒有網路也能看。</p>";
  const body = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>沒有網路｜TripWorld</title><style>body{font-family:system-ui,sans-serif;margin:0;padding:2rem 1.25rem;background:#f8f4ee;color:#2a2620;line-height:1.6}@media (prefers-color-scheme:dark){body{background:#1b1916;color:#eee8df}a{color:#7cc0b8}}h1{font-size:1.4rem}a{color:#2f6f6a}li{margin:.5rem 0;font-size:1.1rem}</style></head><body><h1>目前沒有網路</h1>${list}</body></html>`;
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

function decodeEntities(text) {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
}

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
