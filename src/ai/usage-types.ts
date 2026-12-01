// AI 用量的合計（畫面與伺服器共用）。
export type UsageTotals = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costUsd: number;
};
