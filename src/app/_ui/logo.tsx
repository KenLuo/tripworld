import { connection } from "next/server";
import { Suspense } from "react";

import { logoSeason, logoSvg, type LogoVariant } from "./logo-art";
import type { Season } from "./season";

// TripWorld 標誌（圖形見 logo-art.ts）。季節依當天日期在請求時決定，換季時自動換圖。
// 色彩固定，不隨深色模式改變。

type Props = LogoVariant & { className?: string };

/** 指定季節的標誌。 */
export function LogoMark({ season, className = "h-7 w-7", ...variant }: Props & { season: Season }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block ${className}`}
      // 內容是 logo-art.ts 產生的固定圖形，不含使用者輸入
      dangerouslySetInnerHTML={{ __html: logoSvg(season, variant) }}
    />
  );
}

/** 當季的標誌。日期在請求時才讀取，放在 Suspense 內；等待時以同尺寸的空白佔位，避免版面跳動。 */
export function SeasonLogo({ className = "h-7 w-7", ...variant }: Props) {
  return (
    <Suspense fallback={<span aria-hidden="true" className={`inline-block ${className}`} />}>
      <CurrentSeasonLogo className={className} {...variant} />
    </Suspense>
  );
}

async function CurrentSeasonLogo(props: Props) {
  await connection();
  return <LogoMark season={logoSeason()} {...props} />;
}
