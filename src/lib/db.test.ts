import { afterEach, describe, expect, it, vi } from "vitest";

describe("getPool", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("未設定 DATABASE_URL 時丟出明確錯誤", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { getPool } = await import("./db");
    expect(() => getPool()).toThrow("DATABASE_URL 未設定");
  });

  it("重複呼叫回傳同一個連線池", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user@127.0.0.1:1/none");
    const { getPool } = await import("./db");
    const first = getPool();
    expect(getPool()).toBe(first);
    await first.end();
  });
});
