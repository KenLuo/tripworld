import type { Metadata, Viewport } from "next";

import { ServiceWorker } from "./_ui/service-worker";
import { SiteHeader } from "./_ui/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "TripWorld",
  description: "旅程規劃與記錄",
  appleWebApp: { capable: true, title: "TripWorld", statusBarStyle: "default" },
  // 圖示依當天季節由 src/app/brand/ 產生；public/favicon.ico 只給直接索取 /favicon.ico 的程式
  icons: {
    icon: [
      { url: "/brand/icon.svg", type: "image/svg+xml" },
      { url: "/brand/icon.png", type: "image/png", sizes: "32x32" },
    ],
    apple: [{ url: "/brand/apple-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#1b1916" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <ServiceWorker />
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
      </body>
    </html>
  );
}
