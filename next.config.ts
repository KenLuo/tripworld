import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // sharp 會把 musl 與 wasm 版本也一起追蹤進函式，但 Vercel 執行環境是 glibc x64，用不到。
  // 排除後每次部署的函式約少 27 MB（Vercel 的函式儲存空間依部署累計）。
  outputFileTracingExcludes: {
    "/*": [
      "node_modules/@img/sharp-libvips-linuxmusl-*/**/*",
      "node_modules/@img/sharp-linuxmusl-*/**/*",
      "node_modules/@img/sharp-wasm32/**/*",
    ],
  },
  // Service Worker 本身不能被快取太久，否則改版後手機要很久才會換新。
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
