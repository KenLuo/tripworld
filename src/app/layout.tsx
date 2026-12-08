import type { Metadata, Viewport } from "next";

import { ServiceWorker } from "./_ui/service-worker";
import { SiteHeader } from "./_ui/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "TripWorld",
  description: "旅程規劃與記錄",
  appleWebApp: { capable: true, title: "TripWorld", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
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
