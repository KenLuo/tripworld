import { readFile } from "node:fs/promises";

import { Pool } from "pg";

import { createDb } from "@/db/client";
import { restoreTripBackup } from "@/trip/core";

// 匯入出發前檢查下載的行程備份（里程碑三 T31）：npm run db:import-trip -- <備份檔.json>
// 寫入 IMPORT_DATABASE_URL 指向的資料庫（刻意不用 DATABASE_URL，避免誤寫正式資料庫）。
// 行程已存在時拒絕，不覆蓋。照片檔本身不在備份內，要另外從 R2 複製；座標之後由出發前檢查重新取得。
async function main() {
  const connectionString = process.env.IMPORT_DATABASE_URL;
  if (!connectionString) throw new Error("IMPORT_DATABASE_URL 未設定（指向要匯入的資料庫）");
  const [file] = process.argv.slice(2);
  if (!file) throw new Error("請指定備份檔：npm run db:import-trip -- <備份檔.json>");
  let backup: unknown;
  try {
    backup = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new Error("備份檔讀不到或不是 JSON");
  }

  const pool = new Pool({ connectionString, max: 2 });
  try {
    const tripId = await restoreTripBackup(createDb(pool), backup as Parameters<typeof restoreTripBackup>[1]);
    console.log(`已匯入：${tripId}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // 只輸出錯誤訊息，避免連線字串出現在紀錄裡。
  console.error("匯入失敗：", error instanceof Error ? error.message : "未知錯誤");
  process.exit(1);
});
