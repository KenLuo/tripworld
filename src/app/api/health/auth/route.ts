import { connection } from "next/server";

import { authDiagnostics } from "@/auth/auth";

// 登入設定檢查：正式與預覽網址各開一次，比對代轉是否啟用、密碼指紋是否相同。
// 只回傳網址、是否啟用與密碼指紋，不回傳任何密碼或金鑰。
export async function GET() {
  await connection();
  return Response.json(authDiagnostics(process.env), { headers: { "Cache-Control": "no-store" } });
}
