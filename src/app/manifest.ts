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
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
