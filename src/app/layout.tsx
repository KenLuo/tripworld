import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TripWorld",
  description: "旅程規劃與記錄",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
