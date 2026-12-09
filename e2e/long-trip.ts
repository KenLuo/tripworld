import { eq } from "drizzle-orm";
import { Pool } from "pg";

import { createDb } from "@/db/client";
import { users } from "@/db/schema";
import { loadSeed } from "@/seed/load";
import { longTripSeed } from "@/seed/long-trip";

import { e2eDatabaseUrl } from "./env";

/** 為端對端測試的登入使用者載入長行程（26 天），回傳行程識別碼。重複載入會先移除舊的那一份。 */
export async function loadLongTrip() {
  const pool = new Pool({ connectionString: e2eDatabaseUrl(), max: 1 });
  try {
    const db = createDb(pool);
    const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.email, "e2e-owner@example.com"));
    return await loadSeed(db, longTripSeed(), owner.id);
  } finally {
    await pool.end();
  }
}
