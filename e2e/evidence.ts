import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";

import type { Page } from "@playwright/test";

// 驗收截圖（docs/feedback-pipeline.md 第 7 節）：AI 開發的 workflow 以 AI_EVIDENCE=1 執行端對端測試時，
// 在關鍵步驟存下手機尺寸的截圖，由 workflow 貼到 PR 留言。平常執行測試時不做任何事。
export const EVIDENCE_DIR = "test-results/evidence";

/** 存一張驗收截圖。name 是給擁有者看的說明，例如「每日畫面：新增項目後」。 */
export async function evidence(page: Page, name: string) {
  if (!process.env.AI_EVIDENCE) return;
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = `${createHash("sha1").update(name).digest("hex").slice(0, 12)}.png`;
  await page.screenshot({ path: `${EVIDENCE_DIR}/${file}` });
  // 檔名用雜湊，說明另外記在 captions.tsv，避免中文檔名在網址裡出問題。
  appendFileSync(`${EVIDENCE_DIR}/captions.tsv`, `${file}\t${name.replace(/[\t\n]/g, " ")}\n`);
}
