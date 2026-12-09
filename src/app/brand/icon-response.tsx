import { ImageResponse } from "next/og";
import { connection } from "next/server";

import { logoSeason, logoSvg, type LogoVariant } from "@/app/_ui/logo-art";

// 網站圖示的回應：網址固定，內容依當天季節。快取一小時，換季後最多一小時內更新
// （瀏覽器自己的圖示快取可能更久，屬瀏覽器行為）。
const CACHE = "public, max-age=3600, s-maxage=3600";

export async function svgIcon(variant: LogoVariant) {
  await connection();
  return new Response(logoSvg(logoSeason(), variant), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": CACHE },
  });
}

export async function pngIcon(size: number, variant: LogoVariant) {
  await connection();
  const src = `data:image/svg+xml;base64,${Buffer.from(logoSvg(logoSeason(), variant)).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": CACHE } },
  );
}
