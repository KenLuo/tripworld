import { defineConfig } from "drizzle-kit";

// 產生遷移檔不需要連線；套用遷移由 scripts/migrate.ts 以直連字串執行。
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  casing: "snake_case",
});
