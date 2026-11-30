import { connection } from "next/server";

import { getPool } from "@/lib/db";

// 資料庫連線檢查：只回報是否連得上與伺服器時間，不回傳任何連線資訊。
export async function GET() {
  // 明確標示為每次請求才執行，建置階段不預先產生結果。
  await connection();
  try {
    const result = await getPool().query<{ now: Date; version: string }>(
      "select now() as now, current_setting('server_version') as version",
    );
    const row = result.rows[0];
    return Response.json({ ok: true, now: row.now, postgres: row.version });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
