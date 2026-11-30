import { drizzle } from "drizzle-orm/node-postgres";

import { getPool } from "@/lib/db";

import * as schema from "./schema";

// 型別化的資料存取入口。連線池在第一次使用時才建立。
export function getDb() {
  return drizzle(getPool(), { schema, casing: "snake_case" });
}

export type Db = ReturnType<typeof getDb>;
