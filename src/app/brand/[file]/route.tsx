import { ImageResponse } from "next/og";
import { connection } from "next/server";

import { logoSeason, logoSvg, type LogoVariant } from "@/app/_ui/logo-art";

// 網站與主畫面圖示：網址固定，內容依當天季節。快取一小時，換季後最多一小時內更新
// （瀏覽器與手機系統自己的圖示快取可能更久，已安裝的主畫面圖示也不會自動換）。
const CACHE = "public, max-age=3600, s-maxage=3600";

type Icon = { size: number | null; variant: LogoVariant };

const ICONS: Record<string, Icon> = {
  "icon.svg": { size: null, variant: { compact: true } }, // 分頁圖示（向量）
  "icon.png": { size: 32, variant: { compact: true } }, // 分頁圖示（不支援 SVG 的瀏覽器）
  "apple-icon.png": { size: 180, variant: { fullBleed: true } }, // iOS 主畫面，系統自行裁圓角
  "icon-192.png": { size: 192, variant: {} }, // 加入主畫面（manifest）
  "icon-512.png": { size: 512, variant: {} },
  "maskable-512.png": { size: 512, variant: { maskable: true } }, // Android 自行裁切形狀
};

export async function GET(_request: Request, ctx: RouteContext<"/brand/[file]">) {
  const icon = ICONS[(await ctx.params).file];
  if (!icon) return new Response("Not found", { status: 404 });
  await connection();
  const svg = logoSvg(logoSeason(), icon.variant);
  if (icon.size === null) {
    return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": CACHE } });
  }
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={icon.size} height={icon.size} alt="" />
      </div>
    ),
    { width: icon.size, height: icon.size, headers: { "Cache-Control": CACHE } },
  );
}
