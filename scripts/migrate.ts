import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

// 套用 drizzle/ 內尚未執行的遷移檔。
// 一律使用直連字串：有連線池的連線不支援遷移需要的工作階段操作。
async function main() {
  const connectionString =
    process.env.DATABASE_URL_UNPOOLED ?? process.env.MIGRATE_DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED 未設定，無法執行遷移");
  }
  const pool = new Pool({ connectionString, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
    console.log("遷移完成");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // 只輸出錯誤訊息，避免連線字串出現在紀錄裡。
  console.error("遷移失敗：", error instanceof Error ? error.message : "未知錯誤");
  process.exit(1);
});
