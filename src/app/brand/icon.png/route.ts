import { pngIcon } from "../icon-response";

// 分頁圖示（32px，給不支援 SVG 圖示的瀏覽器）
export function GET() {
  return pngIcon(32, { compact: true });
}
