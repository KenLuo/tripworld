import { Pool } from "pg";

import { createDb } from "@/db/client";
import { loadSeeds, seeds, type SeedKey } from "@/seed/load";

// 載入舊行程種子資料：npm run db:seed（全部）或 npm run db:seed -- hiroshima
// 寫入 DATABASE_URL 指向的資料庫。重複執行會先移除上一次載入的同名行程。
async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL 未設定，無法載入種子資料");

  const requested = process.argv.slice(2);
  const unknown = requested.filter((key) => !(key in seeds));
  if (unknown.length) {
    throw new Error(`沒有這份種子資料：${unknown.join("、")}（可用：${Object.keys(seeds).join("、")}）`);
  }
  const keys = (requested.length ? requested : Object.keys(seeds)) as SeedKey[];

  const pool = new Pool({ connectionString, max: 2 });
  try {
    const result = await loadSeeds(createDb(pool), keys);
    for (const [key, tripId] of Object.entries(result)) {
      console.log(`已載入 ${seeds[key as SeedKey].trip.title}（${key}）：${tripId}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // 只輸出錯誤訊息，避免連線字串出現在紀錄裡。
  console.error("載入失敗：", error instanceof Error ? error.message : "未知錯誤");
  process.exit(1);
});
