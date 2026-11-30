import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import { createDb, type Db } from "@/db/client";

/** 需要真正 PostgreSQL 的測試使用。未設定時相關測試整組略過。 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

/**
 * 刪除臨時資料庫時會強制中斷仍在收尾的連線，連線因此收到「被管理者終止」的錯誤。
 * 這是預期中的結果；不接住的話，測試框架會把它當成未處理的錯誤而判定失敗。
 */
export function ignoreTeardownErrors(pool: Pool) {
  pool.on("error", () => {});
  pool.on("connect", (client) => {
    client.on("error", () => {});
  });
}

/** 建立一個已套用全部遷移的臨時資料庫；用完呼叫 cleanup 刪除。 */
export async function createTestDatabase(): Promise<{
  db: Db;
  pool: Pool;
  cleanup: () => Promise<void>;
}> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL 未設定");
  const name = `tripworld_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new Pool({ connectionString: testDatabaseUrl, max: 1 });
  await admin.query(`create database ${name}`);
  const url = new URL(testDatabaseUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString(), max: 4 });
  ignoreTeardownErrors(pool);
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  return {
    db: createDb(pool),
    pool,
    cleanup: async () => {
      await pool.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}
