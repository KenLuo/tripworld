import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

import { getPool } from "@/lib/db";

import * as schema from "./schema";

/** 以指定的連線池建立型別化的資料存取入口。測試用它接上臨時資料庫。 */
export function createDb(pool: Pool) {
  return drizzle(pool, { schema, casing: "snake_case" });
}

export type Db = ReturnType<typeof createDb>;

/** 應用程式使用的資料存取入口。連線池在第一次使用時才建立。 */
export function getDb(): Db {
  return createDb(getPool());
}
