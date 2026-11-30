import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

// 連線池在第一次查詢時才建立，建置階段不需要資料庫連線。
// 應用程式一律使用有連線池的 DATABASE_URL；
// 資料庫遷移改用 DATABASE_URL_UNPOOLED（直連），不經過這個模組。
let pool: Pool | undefined;

export function getPool(): Pool {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL 未設定");
  }
  pool = new Pool({ connectionString, max: 5 });
  // 讓 Vercel 在函式閒置時回收連線，避免佔用資料庫連線數。
  attachDatabasePool(pool);
  return pool;
}
