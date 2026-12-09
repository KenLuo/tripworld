import { pngIcon } from "../icon-response";

// 加入主畫面的圖示（180px，完整版、滿版，由系統自行裁切圓角）
export function GET() {
  return pngIcon(180, { fullBleed: true });
}
