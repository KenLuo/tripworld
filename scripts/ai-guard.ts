// AI 修改範圍檢查（docs/feedback-pipeline.md 第 5 節），由 CI 對 AI 開的 PR 執行。
// CI 從 PR 的目標分支（main）取出本腳本與規則執行，PR 改了這兩個檔也影響不到檢查本身。
// 用法：node scripts/ai-guard.ts <PR 編號>，需要 GITHUB_TOKEN、GITHUB_REPOSITORY。
import { FORBIDDEN_PATHS, forbiddenChanges } from "../src/ai-pipeline/rules.ts";

const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const pr = process.argv[2];
if (!token || !repo || !/^\d+$/.test(pr ?? "")) {
  console.error("用法：node scripts/ai-guard.ts <PR 編號>（需要 GITHUB_TOKEN、GITHUB_REPOSITORY）");
  process.exit(2);
}

type FileRow = { filename: string; previous_filename?: string };
const files: string[] = [];
for (let page = 1; ; page++) {
  const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (!response.ok) {
    console.error(`讀取 PR 的變更檔案失敗（GitHub 回應 ${response.status}）`);
    process.exit(2);
  }
  const batch = (await response.json()) as FileRow[];
  for (const row of batch) files.push(row.filename, ...(row.previous_filename ? [row.previous_filename] : []));
  if (batch.length < 100) break;
}

const hits = forbiddenChanges(files);
if (hits.length) {
  console.error("::error::AI 的 PR 修改了不得修改的路徑，需由擁有者處理：");
  for (const file of hits) console.error(`  - ${file}`);
  console.error(`禁改清單：${FORBIDDEN_PATHS.join("、")}`);
  process.exit(1);
}
console.log(`AI 修改範圍檢查通過（${files.length} 個檔案）`);
