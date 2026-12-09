import { connection } from "next/server";

import { getDb } from "@/db/client";
import { purgeExpiredGeo } from "@/places/service";

import { cronAuthorized } from "../authorize";

// 每日排程：依地圖服務條款，清除取得超過 30 天的座標快取。
// 由 Vercel Cron 呼叫（vercel.json），以環境變數 CRON_SECRET 驗證；沒有設定時一律拒絕。
export async function GET(request: Request) {
  await connection();
  if (!cronAuthorized(request)) return Response.json({ ok: false }, { status: 401 });

  const cleared = await purgeExpiredGeo(getDb());
  return Response.json({ ok: true, cleared });
}
