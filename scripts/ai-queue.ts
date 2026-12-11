// AI 開發的佇列（docs/feedback-pipeline.md 第 6、9 節），由 .github/workflows/ai-queue.yml 執行。
// 1. 依觸發事件把 issue 或 PR 放進佇列（ai:queued）；只接受 repo 擁有者的動作。
// 2. 依規則挑出下一件，標成 ai:working，以 workflow_dispatch 啟動 ai-dev.yml。
// 用 workflow_dispatch 而不是改標籤觸發：以 GITHUB_TOKEN 改標籤不會觸發其他 workflow。
import { readFileSync } from "node:fs";

import {
  dailyCapMarker,
  LABELS,
  LIMITS,
  issueFromBranch,
  mentionsClaude,
  needsSync,
  pickNext,
  type QueueItem,
  taiwanMidnightUtc,
} from "../src/ai-pipeline/rules.ts";

const token = required("GITHUB_TOKEN");
const repo = required("GITHUB_REPOSITORY");
const owner = required("REPO_OWNER");
const eventName = process.env.GITHUB_EVENT_NAME ?? "";
const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) : {};

const REVISION_MARKER = "<!-- ai-revision -->";
const DEV_WORKFLOW = "ai-dev.yml";
/** 標成 ai:working 卻沒有執行中的 ai-dev 超過這麼久，視為中斷。 */
const STALE_MS = 15 * 60_000;

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`缺少環境變數 ${name}`);
  return value;
}

async function gh<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok && !(init.method === "DELETE" && response.status === 404)) {
    throw new Error(`GitHub ${init.method ?? "GET"} ${path} 回應 ${response.status}`);
  }
  return (response.status === 204 || response.status === 404 ? null : await response.json()) as T;
}

async function setLabels(number: number, add: string[], remove: string[]) {
  for (const name of remove) await gh(`/issues/${number}/labels/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (add.length) await gh(`/issues/${number}/labels`, { method: "POST", body: { labels: add } });
}

async function comment(number: number, body: string) {
  await gh(`/issues/${number}/comments`, { method: "POST", body: { body } });
}

async function listComments(number: number) {
  const all: { body?: string }[] = [];
  for (let page = 1; ; page++) {
    const batch = await gh<{ body?: string }[]>(`/issues/${number}/comments?per_page=100&page=${page}`);
    all.push(...batch);
    if (batch.length < 100) return all;
  }
}

type Labelled = { labels: { name: string }[] };
const names = (item: Labelled) => item.labels.map((l) => l.name);

/** 修改既有 AI PR：計算已排過幾輪，超過上限交給擁有者。 */
async function queueRevision(prNumber: number, labels: string[]) {
  if (!labels.includes(LABELS.pr)) return;
  const rounds = (await listComments(prNumber)).filter((c) => c.body?.includes(REVISION_MARKER)).length;
  if (rounds >= LIMITS.revisionRounds) {
    await setLabels(prNumber, [LABELS.needsOwner], [LABELS.queued]);
    await comment(
      prNumber,
      `@${owner} 已退回修改 ${rounds} 輪，達上限 ${LIMITS.revisionRounds} 輪，交由擁有者決定。通常代表需求需要再釐清。\n\n${REVISION_MARKER.replace("revision", "revision-limit")}`,
    );
    return;
  }
  await setLabels(prNumber, [LABELS.queued], [LABELS.failed, LABELS.needsOwner]);
  await comment(prNumber, `第 ${rounds + 1} 輪修改已排入佇列（上限 ${LIMITS.revisionRounds} 輪）。\n\n${REVISION_MARKER}`);
}

/** 依觸發事件放進佇列。 */
async function intake() {
  const sender: string | undefined = event.sender?.login;
  if (sender !== owner) return;

  if (eventName === "issues" && event.action === "labeled" && event.label?.name === LABELS.ready && !event.issue.pull_request) {
    await setLabels(event.issue.number, [LABELS.queued], [LABELS.ready, LABELS.failed, LABELS.needsOwner]);
    return;
  }

  if (eventName === "issue_comment" && event.action === "created" && mentionsClaude(event.comment?.body)) {
    const labels = names(event.issue);
    if (event.issue.pull_request) {
      await queueRevision(event.issue.number, labels);
    } else if (labels.includes(LABELS.needsOwner) || labels.includes(LABELS.failed)) {
      await setLabels(event.issue.number, [LABELS.queued], [LABELS.failed, LABELS.needsOwner]);
    }
    return;
  }

  if (eventName === "pull_request_review" && event.action === "submitted" && event.review?.state === "changes_requested") {
    await queueRevision(event.pull_request.number, names(event.pull_request));
  }
}

/**
 * 補收漏掉的 ai:ready：事件觸發的執行可能被取消（同時有多個標籤事件時，排隊中的執行會被後來的取代），
 * 所以每次執行都掃一遍。只收擁有者加上的標籤。
 */
async function sweepReady() {
  const rows = await gh<(Labelled & { number: number; pull_request?: unknown })[]>(
    `/issues?state=open&labels=${encodeURIComponent(LABELS.ready)}&per_page=100`,
  );
  for (const row of rows) {
    if (row.pull_request) continue;
    const events: { event: string; label?: { name: string }; actor?: { login: string } }[] = [];
    for (let page = 1; ; page++) {
      const batch = await gh<typeof events>(`/issues/${row.number}/events?per_page=100&page=${page}`);
      events.push(...batch);
      if (batch.length < 100) break;
    }
    const labelled = events.filter((e) => e.event === "labeled" && e.label?.name === LABELS.ready).at(-1);
    if (labelled?.actor?.login !== owner) continue;
    await setLabels(row.number, [LABELS.queued], [LABELS.ready, LABELS.failed, LABELS.needsOwner]);
    console.log(`已補收 #${row.number} 進佇列`);
  }
}

type IssueRow = Labelled & { number: number; created_at: string; updated_at: string; pull_request?: unknown };

async function loadItems(): Promise<(QueueItem & { updatedAt: string })[]> {
  const rows: IssueRow[] = [];
  for (let page = 1; ; page++) {
    const batch = await gh<IssueRow[]>(`/issues?state=open&per_page=100&page=${page}`);
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  const drafts = new Set<number>();
  for (let page = 1; ; page++) {
    const batch = await gh<{ number: number; draft: boolean }[]>(`/pulls?state=open&per_page=100&page=${page}`);
    for (const pr of batch) if (pr.draft) drafts.add(pr.number);
    if (batch.length < 100) break;
  }
  return rows
    .filter((row) => names(row).some((n) => n.startsWith("ai:")))
    .map((row) => ({
      number: row.number,
      isPr: !!row.pull_request,
      draft: drafts.has(row.number),
      labels: names(row),
      // 以建立時間近似進入佇列的先後。
      queuedAt: row.created_at,
      updatedAt: row.updated_at,
    }));
}

async function countRuns(query: string) {
  const data = await gh<{ total_count: number }>(`/actions/workflows/${DEV_WORKFLOW}/runs?per_page=1&${query}`);
  return data.total_count;
}

/** 標著 ai:working 卻沒有執行中的 ai-dev，通常是工作被整個取消；改標失敗，避免佇列卡死。 */
async function releaseStale(items: (QueueItem & { updatedAt: string })[]) {
  const working = items.filter((i) => i.labels.includes(LABELS.working));
  if (!working.length) return;
  const active = (await countRuns("status=in_progress")) + (await countRuns("status=queued"));
  if (active > 0) return;
  for (const item of working) {
    if (Date.now() - new Date(item.updatedAt).getTime() < STALE_MS) continue;
    await setLabels(item.number, [LABELS.failed], [LABELS.working]);
    await comment(item.number, `@${owner} AI 工作中斷（沒有執行中的開發工作），已標為失敗。留言 \`@claude\` 可以重新排入佇列。`);
    item.labels = item.labels.filter((l) => l !== LABELS.working).concat(LABELS.failed);
  }
}

/** 擁有者核准的 AI PR 會自動合併，視為已驗收，不再佔待驗收名額。 */
function approvedNow(): number | null {
  if (eventName !== "pull_request_review" || event.review?.state !== "approved" || event.sender?.login !== owner) return null;
  return event.pull_request.number;
}

/**
 * AI 的 PR 由自動合併（GITHUB_TOKEN）合併時，GitHub 不會依 `Closes #N` 關閉 issue，
 * 由這裡補上：最近合併的 AI PR，對應的 issue 還開著就關閉。
 */
async function closeMergedIssues() {
  const prs = await gh<{ number: number; merged_at: string | null; head: { ref: string } }[]>(
    "/pulls?state=closed&sort=updated&direction=desc&per_page=30",
  );
  for (const pr of prs) {
    const issue = issueFromBranch(pr.head.ref);
    if (!pr.merged_at || issue === null) continue;
    const row = await gh<{ state: string; pull_request?: unknown }>(`/issues/${issue}`);
    if (row.state !== "open" || row.pull_request) continue;
    await comment(issue, `已由 #${pr.number} 完成並合併。`);
    await gh(`/issues/${issue}`, { method: "PATCH", body: { state: "closed", state_reason: "completed" } });
    console.log(`已關閉 #${issue}（#${pr.number} 已合併）`);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type PullState = { number: number; draft: boolean; merged: boolean; mergeable_state: string | null; head: { ref: string } } & Labelled;

/** GitHub 在 main 變動後才重新計算能否合併，剛開始可能是 unknown；稍等再問。 */
async function pullState(number: number) {
  let pr = await gh<PullState>(`/pulls/${number}`);
  for (let i = 0; i < 3 && (pr.mergeable_state === null || pr.mergeable_state === "unknown"); i++) {
    await sleep(3000);
    pr = await gh<PullState>(`/pulls/${number}`);
  }
  return pr;
}

/**
 * 擁有者核准後自動合併通常幾秒內完成，但由 GITHUB_TOKEN 合併不會再觸發 workflow。
 * 在核准事件裡等它合併（最多約 2 分鐘），之後檢查衝突時才看得到新的 main。
 */
async function waitForApprovedMerge(number: number | null) {
  if (number === null) return;
  for (let i = 0; i < 12; i++) {
    const pr = await gh<PullState>(`/pulls/${number}`);
    if (pr.merged || pr.mergeable_state === "dirty") return;
    await sleep(10_000);
  }
}

/**
 * 等待驗收的 AI PR 若與 main 衝突（通常是另一件先合併、改到同一個檔案），標上 ai:sync，
 * 由佇列優先安排 AI 合併 main 並解決衝突。不算退回輪數。
 */
async function markConflicted() {
  const prs: PullState[] = [];
  for (let page = 1; ; page++) {
    const batch = await gh<PullState[]>(`/pulls?state=open&per_page=100&page=${page}`);
    prs.push(...batch);
    if (batch.length < 100) break;
  }
  for (const listed of prs) {
    if (issueFromBranch(listed.head.ref) === null) continue;
    if (!needsSync({ draft: listed.draft, labels: names(listed), mergeableState: "dirty" })) continue;
    const pr = await pullState(listed.number);
    if (!needsSync({ draft: pr.draft, labels: names(pr), mergeableState: pr.mergeable_state })) continue;
    await setLabels(pr.number, [LABELS.sync], []);
    await comment(pr.number, "這個 PR 與 main 衝突（通常是另一件先合併、改到同一個檔案），已排入自動同步：AI 會合併 main 並解決衝突，不算退回輪數。已經核准的話不用再按一次。");
    console.log(`#${pr.number} 與 main 衝突，排入同步`);
  }
}

/** 被每日上限擋住時，在排隊中的每一件留一次說明（每件每天一次），免得看起來像卡住。 */
async function noteDailyCap(items: QueueItem[]) {
  const marker = dailyCapMarker(new Date());
  for (const item of items) {
    if (!item.labels.includes(LABELS.queued)) continue;
    const comments = await listComments(item.number);
    if (comments.some((c) => c.body?.includes(marker))) continue;
    await comment(
      item.number,
      `今天的 AI 開發已達每日安全上限 ${LIMITS.dailyRuns} 次，這件會在台灣時間午夜過後自動開始。\n\n${marker}`,
    );
    console.log(`已在 #${item.number} 說明每日上限`);
  }
}

async function promote() {
  const approved = approvedNow();
  // 剛核准的 PR 不佔待驗收名額；但若它衝突需要同步，仍要排進來。
  const items = (await loadItems()).filter((i) => i.number !== approved || i.labels.includes(LABELS.sync));
  await releaseStale(items);
  const runsToday = await countRuns(`created=${encodeURIComponent(`>=${taiwanMidnightUtc(new Date()).toISOString()}`)}`);
  const decision = pickNext({ items, runsToday });
  if (decision.action === "wait") {
    console.log(`不啟動：${decision.reason}`);
    if (decision.dailyCap) await noteDailyCap(items);
    return;
  }
  await setLabels(decision.number, [LABELS.working], [LABELS.queued, LABELS.sync]);
  await gh(`/actions/workflows/${DEV_WORKFLOW}/dispatches`, {
    method: "POST",
    body: { ref: "main", inputs: { number: String(decision.number), mode: decision.mode } },
  });
  const modeText = { new: "新工作", revise: "修改", sync: "同步 main" }[decision.mode];
  console.log(`已啟動 #${decision.number}（${modeText}）`);
}

await intake();
await sweepReady();
await waitForApprovedMerge(approvedNow());
await closeMergedIssues();
await markConflicted();
await promote();
