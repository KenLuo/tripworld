import { describe, expect, it } from "vitest";

import { costUsd, formatUsd, totalTokens } from "./pricing";

describe("AI 費用估算", () => {
  it("依模型的公開價格計算輸入、輸出與快取讀寫", () => {
    const usage = { model: "claude-opus-5-5", inputTokens: 1_000_000, outputTokens: 1_000_000, cacheWriteTokens: 1_000_000, cacheReadTokens: 1_000_000 };
    // $4 + $20 + $5（寫入為 1.25 倍）+ $0.2
    expect(costUsd(usage)).toBeCloseTo(29.2, 6);
    expect(totalTokens(usage)).toBe(4_000_000);
    // 伺服器端改由其他模型回答時，以實際回答的模型計價
    expect(costUsd({ ...usage, model: "claude-opus-4-8", cacheWriteTokens: 0, cacheReadTokens: 0 })).toBeCloseTo(30, 6);
    // 不認得的模型用預設模型的價格
    expect(costUsd({ ...usage, model: "claude-unknown", cacheWriteTokens: 0, cacheReadTokens: 0 })).toBeCloseTo(24, 6);
  });

  it("顯示格式", () => {
    expect(formatUsd(0.01234)).toBe("$0.0123");
    expect(formatUsd(0.00001)).toBe("<$0.0001");
    expect(formatUsd(12.345)).toBe("$12.35");
  });
});
