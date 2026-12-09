import { svgIcon } from "../icon-response";

// 分頁圖示（向量，小尺寸簡化版）
export function GET() {
  return svgIcon({ compact: true });
}
