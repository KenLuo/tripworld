// Claude API 的公開價格（美元，每百萬 token，2026-11 查證），用來估算每次呼叫的費用。
// 實際金額以 Anthropic 帳單為準；伺服器端改用其他模型回答時，依實際回答的模型計價。

export type AiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  /** 網路搜尋次數（每次另外計費）。 */
  webSearches?: number;
};

/** 網路搜尋每次的費用（美元；每千次 10 美元）。 */
export const WEB_SEARCH_USD = 0.01;

type Price = { input: number; output: number; cacheWrite: number; cacheRead: number };

// 快取寫入（5 分鐘）為輸入價的 1.25 倍。
const price = (input: number, output: number, cacheRead: number): Price => ({ input, output, cacheWrite: input * 1.25, cacheRead });

const PRICES: Record<string, Price> = {
  "claude-opus-5-5": price(4, 20, 0.2),
  "claude-opus-5": price(5, 25, 0.5),
  "claude-opus-4-8": price(5, 25, 0.5),
  "claude-opus-4-7": price(5, 25, 0.5),
  "claude-sonnet-5-5": price(2, 10, 0.1),
  "claude-sonnet-5": price(2, 10, 0.2),
  "claude-haiku-5-5": price(0.1, 0.5, 0.01),
};

export function priceOf(model: string): Price {
  if (PRICES[model]) return PRICES[model];
  const key = Object.keys(PRICES).find((k) => model.startsWith(k));
  return PRICES[key ?? "claude-opus-5-5"];
}

export function costUsd(usage: AiUsage) {
  const p = priceOf(usage.model);
  return (
    (usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheWriteTokens * p.cacheWrite +
      usage.cacheReadTokens * p.cacheRead) /
      1_000_000 +
    (usage.webSearches ?? 0) * WEB_SEARCH_USD
  );
}

/** 顯示用：$0.0123；不到 0.0001 美元顯示 <$0.0001。 */
export function formatUsd(value: number) {
  if (value > 0 && value < 0.0001) return "<$0.0001";
  return `$${value < 1 ? value.toFixed(4) : value.toFixed(2)}`;
}

export function formatTokens(value: number) {
  return value.toLocaleString("en-US");
}

/** 全部 token（輸入含快取讀寫，加上輸出）。 */
export function totalTokens(usage: Pick<AiUsage, "inputTokens" | "outputTokens" | "cacheWriteTokens" | "cacheReadTokens">) {
  return usage.inputTokens + usage.outputTokens + usage.cacheWriteTokens + usage.cacheReadTokens;
}
