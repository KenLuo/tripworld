import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ignoreTeardownErrors } from "@/test/db";

// 對真正的 PostgreSQL 套用遷移檔並檢查資料庫限制式。
// 需要 TEST_DATABASE_URL（CI 會提供）；未設定時整組略過。
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("遷移檔與資料庫限制式", () => {
  // 每次測試建立一個臨時資料庫，結束後刪除，不影響其他資料。
  const dbName = `tripworld_test_${Date.now()}`;
  let admin: Pool;
  let pool: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: url, max: 1 });
    await admin.query(`create database ${dbName}`);
    const testUrl = new URL(url!);
    testUrl.pathname = `/${dbName}`;
    pool = new Pool({ connectionString: testUrl.toString(), max: 1 });
    ignoreTeardownErrors(pool);
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  });

  afterAll(async () => {
    await pool.end();
    await admin.query(`drop database ${dbName} with (force)`);
    await admin.end();
  });

  const one = async (sql: string, params: unknown[] = []) =>
    (await pool.query(sql, params)).rows[0];

  it("建立全部 34 張資料表（含登入用的 3 張、地點查詢快取、行程草案 2 張、AI 用量、住宿建議、一鍵排行程 2 張、天氣用量、旅途記錄、一次性邀請連結）", async () => {
    const row = await one(
      "select count(*)::int as n from information_schema.tables where table_schema = 'public'",
    );
    expect(row.n).toBe(34);
  });

  it("重複執行遷移不會出錯", async () => {
    await expect(
      migrate(drizzle(pool), { migrationsFolder: "./drizzle" }),
    ).resolves.toBeUndefined();
  });

  it("座標必須三欄同時有值或同時為空", async () => {
    await expect(
      pool.query("insert into place (kind, name, geo_lat) values ('sight', '測試', 34.29)"),
    ).rejects.toThrow(/place_geo_all_or_none/);
  });

  it("已驗證的地點必須有識別碼", async () => {
    await expect(
      pool.query("insert into place (kind, name, verification) values ('sight', '測試', 'verified')"),
    ).rejects.toThrow(/place_verified_has_provider_id/);
  });

  it("同一地圖服務的識別碼不可重複", async () => {
    const insert =
      "insert into place (kind, name, verification, provider, provider_place_id) values ('sight', $1, 'verified', 'google', 'dup-1')";
    await pool.query(insert, ["甲"]);
    await expect(pool.query(insert, ["乙"])).rejects.toThrow(/place_provider_id_unique/);
  });

  it("每天最多一個主版本；移除版本後項目回到未排入", async () => {
    const city = await one("insert into place (kind, name) values ('city', '廣島') returning id");
    const trip = await one(
      "insert into trip (title, start_date, total_nights, timezone) values ('廣島散步', '2026-06-04', 5, 'Asia/Tokyo') returning id",
    );
    const segment = await one(
      "insert into trip_segment (trip_id, \"order\", city_place_id, nights) values ($1, 0, $2, 5) returning id",
      [trip.id, city.id],
    );
    const day = await one(
      "insert into trip_day (segment_id, day_index) values ($1, 0) returning id",
      [segment.id],
    );
    const primary = await one(
      "insert into day_variant (day_id, is_primary, label) values ($1, true, '主行程') returning id",
      [day.id],
    );
    await pool.query(
      "insert into day_variant (day_id, is_primary, label) values ($1, false, '備案：兔子島')",
      [day.id],
    );
    await expect(
      pool.query("insert into day_variant (day_id, is_primary, label) values ($1, true, '第二個主行程')", [
        day.id,
      ]),
    ).rejects.toThrow(/day_variant_one_primary_per_day/);

    const item = await one(
      "insert into item (trip_id, variant_id, kind, title, source) values ($1, $2, 'sight', '和平紀念公園', 'user') returning id",
      [trip.id, primary.id],
    );
    await pool.query("delete from trip_day where id = $1", [day.id]);
    const after = await one("select variant_id from item where id = $1", [item.id]);
    expect(after.variant_id).toBeNull();
  });

  it("城市段至少一晚", async () => {
    const city = await one("insert into place (kind, name) values ('city', '宮島') returning id");
    const trip = await one(
      "insert into trip (title, start_date, total_nights, timezone) values ('測試', '2026-06-04', 1, 'Asia/Tokyo') returning id",
    );
    await expect(
      pool.query(
        "insert into trip_segment (trip_id, \"order\", city_place_id, nights) values ($1, 0, $2, 0)",
        [trip.id, city.id],
      ),
    ).rejects.toThrow(/trip_segment_nights_positive/);
  });

  it("邀請名單的信箱必須是小寫", async () => {
    await expect(
      pool.query("insert into invite (email) values ('Someone@Example.com')"),
    ).rejects.toThrow(/invite_email_lowercase/);
  });
});
