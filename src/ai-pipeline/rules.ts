// 回饋自動開發流程（docs/feedback-pipeline.md）的規則：AI 不得修改的路徑、佇列的調度判斷。
// 這個檔案由 GitHub Actions 的腳本（scripts/ai-queue.ts、scripts/ai-guard.ts）使用，
// 不使用 `@/` 路徑別名，讓 CI 可以直接從主分支取出執行。本檔本身也在禁改清單內。

/** AI 開的 PR 不得修改的路徑（第 5 節）。以「/」結尾的是整個資料夾。 */
export const FORBIDDEN_PATHS = [
  // 資料庫結構
  "src/db/schema.ts",
  "drizzle/",
  // 權限與登入
  "src/auth/",
  // Google Places（服務條款）
  "src/places/",
  // CI、workflow 與 AI 的指示
  ".github/",
  // 套件
  "package.json",
  "package-lock.json",
  // 部署設定（建置指令會套用遷移）
  "vercel.json",
  // 工作守則
  "CLAUDE.md",
  "AGENTS.md",
  // 這套流程本身
  "src/ai-pipeline/",
  "scripts/ai-",
] as const;

/** 列出變更檔案中落在禁改清單的項目。 */
export function forbiddenChanges(files: readonly string[]) {
  return files.filter((file) => FORBIDDEN_PATHS.some((rule) => file === rule || (isPrefix(rule) && file.startsWith(rule))));
}

function isPrefix(rule: string) {
  return rule.endsWith("/") || rule.endsWith("-");
}

export const LABELS = {
  ready: "ai:ready",
  queued: "ai:queued",
  working: "ai:working",
  needsOwner: "ai:needs-owner",
  failed: "ai:failed",
  pr: "ai:pr",
  /** AI 的 PR 與 main 衝突，等待自動同步（合併 main 並解決衝突，不算退回輪數）。 */
  sync: "ai:sync",
} as const;

export const LIMITS = {
  /** 待驗收的 AI PR 上限（第 6 節）。 */
  pendingPrs: 5,
  /** 每日安全上限（台灣日期），只防失控。 */
  dailyRuns: 20,
  /** 驗收退回最多幾輪，超過交給擁有者。 */
  revisionRounds: 3,
} as const;

/** issue 或 PR 在佇列裡的樣子。GitHub 的 issues API 會把 PR 也列出來。 */
export type QueueItem = {
  number: number;
  isPr: boolean;
  draft: boolean;
  labels: string[];
  /** 進入佇列的時間（ISO 字串），先進先出。 */
  queuedAt: string;
};

export type QueueState = {
  /** 所有開著、帶 AI 標籤的 issue 與 PR。 */
  items: QueueItem[];
  /** 今天（台灣日期）已經啟動的 AI 開發次數。 */
  runsToday: number;
};

export type QueueDecision =
  | { action: "dispatch"; number: number; mode: "new" | "revise" | "sync" }
  /** dailyCap：有工作可做，只是被每日上限擋住（午夜後自動開始）。 */
  | { action: "wait"; reason: string; dailyCap?: true };

/** 待驗收的 AI PR：開著、帶 ai:pr、不是 Draft、沒有標失敗。Draft 與失敗的不佔名額。 */
export function pendingPrCount(items: readonly QueueItem[]) {
  return items.filter((i) => i.isPr && !i.draft && i.labels.includes(LABELS.pr) && !i.labels.includes(LABELS.failed)).length;
}

/**
 * 決定下一件要做的事。一次只跑一個；修改既有 PR（revise）不會增加待驗收數，所以不受待驗收上限限制；
 * 新的 issue 要等待驗收數低於上限。同類之中先進先出。
 */
export function pickNext(state: QueueState): QueueDecision {
  if (state.items.some((i) => i.labels.includes(LABELS.working))) return { action: "wait", reason: "已有 AI 工作進行中" };

  const queued = state.items
    .filter((i) => i.labels.includes(LABELS.queued))
    .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt) || a.number - b.number);
  let next: QueueDecision;
  // 同步 main 最優先：衝突的 PR 即使擁有者核准了也合併不了。
  const sync = state.items
    .filter((i) => i.isPr && i.labels.includes(LABELS.sync))
    .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt) || a.number - b.number)[0];
  const revision = queued.find((i) => i.isPr);
  const issue = queued.find((i) => !i.isPr);
  const pending = pendingPrCount(state.items);
  if (sync) next = { action: "dispatch", number: sync.number, mode: "sync" };
  else if (revision) next = { action: "dispatch", number: revision.number, mode: "revise" };
  else if (!issue) return { action: "wait", reason: "佇列是空的" };
  else if (pending >= LIMITS.pendingPrs) {
    return { action: "wait", reason: `待驗收的 AI PR 已有 ${pending} 個，達上限 ${LIMITS.pendingPrs}` };
  } else next = { action: "dispatch", number: issue.number, mode: "new" };

  if (state.runsToday >= LIMITS.dailyRuns) {
    return { action: "wait", reason: `今天已達每日安全上限 ${LIMITS.dailyRuns} 次`, dailyCap: true };
  }
  return next;
}

/**
 * 需要自動同步 main 的 AI PR：開著、不是 Draft、帶 ai:pr，沒有失敗、等待擁有者、已在佇列或處理中，
 * 且 GitHub 判定與 main 衝突（mergeable_state 為 dirty）。
 */
export function needsSync(pr: { draft: boolean; labels: readonly string[]; mergeableState: string | null }) {
  const busy = [LABELS.failed, LABELS.needsOwner, LABELS.queued, LABELS.working, LABELS.sync] as string[];
  return !pr.draft && pr.labels.includes(LABELS.pr) && !pr.labels.some((l) => busy.includes(l)) && pr.mergeableState === "dirty";
}

/** 台灣日期（YYYY-MM-DD）。 */
export function taiwanDate(now: Date) {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

/** 被每日上限擋住時留在 issue 的說明；每件每天只留一次，以這個標記判斷。 */
export function dailyCapMarker(now: Date) {
  return `<!-- ai-daily-cap:${taiwanDate(now)} -->`;
}

/** 台灣日期當天 0 點的 UTC 時間，用來計算「今天」的執行次數。 */
export function taiwanMidnightUtc(now: Date) {
  const taipei = new Date(now.getTime() + 8 * 3600_000);
  return new Date(Date.UTC(taipei.getUTCFullYear(), taipei.getUTCMonth(), taipei.getUTCDate()) - 8 * 3600_000);
}

/** 內容提到 @claude（不分大小寫）。 */
export function mentionsClaude(text: string | null | undefined) {
  return /(^|\s)@claude\b/i.test(text ?? "");
}

export function issueBranch(issueNumber: number) {
  return `ai/issue-${issueNumber}`;
}

/** 從 AI 分支名稱取回 issue 編號。 */
export function issueFromBranch(branch: string) {
  const match = /^ai\/issue-(\d+)$/.exec(branch);
  return match ? Number(match[1]) : null;
}
