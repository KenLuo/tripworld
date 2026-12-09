import type { MetadataRoute } from "next";

// 加到主畫面（T18）：從主畫面打開直接是行程列表，旅途中的行程會連到「帶出門看」。
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TripWorld",
    short_name: "TripWorld",
    description: "旅程規劃與記錄",
    lang: "zh-Hant",
    start_url: "/trips",
    scope: "/",
    display: "standalone",
    background_color: "#f8f4ee",
    theme_color: "#2f6f6a",
    icons: [
      // 季節標誌（src/app/brand/），安裝時是哪一季就是哪一季的圖
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
