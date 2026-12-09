import { z } from "zod";

// 畫面上的回饋（docs/feedback-pipeline.md）：擁有者送出的回饋整理成 GitHub issue，
// 由 GitHub Actions 上的 AI 領取開發。這裡只負責整理內容與呼叫 GitHub，權限在 src/auth/permissions.ts。
// issue 只帶路由、版本與裝置，不帶行程內容、訂位代號等資料。

export const FEEDBACK_TYPES = {
  bug: { label: "錯誤", issueLabel: "type:bug" },
  improvement: { label: "改善建議", issueLabel: "type:improvement" },
  feature: { label: "新功能", issueLabel: "type:feature" },
} as const;
export type FeedbackType = keyof typeof FEEDBACK_TYPES;

/** 打開回饋視窗時預設選的類型：大多數回饋是改善建議（#78）。 */
export const DEFAULT_FEEDBACK_TYPE: FeedbackType = "improvement";

export const MAX_DESCRIPTION = 4000;

/** 成功建立 issue 後，回饋視窗顯示結果多久自動關閉（毫秒）。 */
export const FEEDBACK_AUTO_CLOSE_MS = 1000;

/** 送出結果是否要自動關閉視窗：只有成功建立 issue 才關；失敗時留著讓使用者看訊息、重送。 */
export function shouldAutoCloseFeedback(result: { kind: "done" | "error" } | null): boolean {
  return result?.kind === "done";
}

/** 瀏覽器送來的內容。 */
export const feedbackInputSchema = z.object({
  type: z.enum(Object.keys(FEEDBACK_TYPES) as [FeedbackType, ...FeedbackType[]], { error: "請選擇回饋類型" }),
  description: z
    .string()
    .trim()
    .min(1, { error: "請描述遇到的狀況或想要的改變" })
    .max(MAX_DESCRIPTION, { error: `描述請在 ${MAX_DESCRIPTION} 字以內` }),
  path: z.string().startsWith("/").max(300),
  viewport: z.object({
    width: z.number().int().min(0).max(10000),
    height: z.number().int().min(0).max(10000),
  }),
});
export type FeedbackInput = z.infer<typeof feedbackInputSchema>;

/** 伺服器端補上的資訊。 */
export type FeedbackContext = {
  userAgent: string | null;
  /** 部署版本（VERCEL_GIT_COMMIT_SHA）。 */
  commit: string | null;
  /** production、preview 或 development。 */
  environment: string;
  now: Date;
};

export type FeedbackIssue = { title: string; body: string; labels: string[] };

/** issue 內文的標記，讓 workflow 認得這是畫面送來的回饋。 */
export const FEEDBACK_MARKER = "<!-- tripworld-feedback -->";

const TITLE_LENGTH = 60;

function taiwanTime(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/** 放進表格的一格：去掉換行、反引號，跳脫直線。 */
function cell(value: string) {
  return value.replace(/[\r\n`]+/g, " ").replace(/\|/g, "\\|").trim();
}

export function buildFeedbackIssue(input: FeedbackInput, context: FeedbackContext): FeedbackIssue {
  const type = FEEDBACK_TYPES[input.type];
  const firstLine = input.description.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";
  const chars = Array.from(firstLine);
  const summary = chars.length > TITLE_LENGTH ? `${chars.slice(0, TITLE_LENGTH).join("")}…` : firstLine;

  const rows: [string, string][] = [
    ["頁面", `\`${cell(input.path)}\``],
    ["版本", context.commit ? `\`${cell(context.commit.slice(0, 7))}\`` : "（未知）"],
    ["環境", cell(context.environment)],
    ["裝置", context.userAgent ? cell(context.userAgent) : "（未知）"],
    ["畫面", `${input.viewport.width}×${input.viewport.height}`],
    ["時間", `${taiwanTime(context.now)}（台灣）`],
  ];
  const body = [
    input.description,
    "",
    "---",
    "",
    "| 項目 | 內容 |",
    "|---|---|",
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    "",
    FEEDBACK_MARKER,
  ].join("\n");

  // 只有正式環境送來的回饋直接交給 AI；本機開發時送的多半是測試，不自動開工。
  const labels = ["feedback", type.issueLabel, `env:${context.environment}`];
  if (context.environment === "production") labels.push("ai:ready");

  return { title: `[${type.label}] ${summary}`, body, labels };
}

export class FeedbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedbackError";
  }
}

export type FeedbackConfig = { token: string; repo: string };

const REPO = /^[\w.-]+\/[\w.-]+$/;

/**
 * 回饋功能的設定：`GITHUB_FEEDBACK_TOKEN`（只開本 repo Issues 讀寫的 fine-grained token）與
 * `GITHUB_FEEDBACK_REPO`（owner/repo；沒有設定時用 Vercel 提供的 repo 資訊）。不齊時回傳 null。
 */
export function feedbackConfigFromEnv(env: Record<string, string | undefined> = process.env): FeedbackConfig | null {
  const token = env.GITHUB_FEEDBACK_TOKEN?.trim();
  const repo =
    env.GITHUB_FEEDBACK_REPO?.trim() ||
    (env.VERCEL_GIT_REPO_OWNER && env.VERCEL_GIT_REPO_SLUG ? `${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}` : "");
  if (!token || !REPO.test(repo)) return null;
  return { token, repo };
}

/** 建立 GitHub issue。錯誤訊息只含 GitHub 的狀態碼，不含權杖或回應內文。 */
export async function createFeedbackIssue(
  config: FeedbackConfig,
  issue: FeedbackIssue,
  fetchImpl: typeof fetch = fetch,
): Promise<{ number: number; url: string }> {
  let response: Response;
  try {
    response = await fetchImpl(`https://api.github.com/repos/${config.repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "tripworld-feedback",
      },
      body: JSON.stringify(issue),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new FeedbackError("連不上 GitHub，請稍後再試");
  }
  if (response.status !== 201) {
    throw new FeedbackError(`回饋送出失敗（GitHub 回應 ${response.status}）`);
  }
  const data = (await response.json()) as { number?: unknown; html_url?: unknown };
  if (typeof data.number !== "number" || typeof data.html_url !== "string") {
    throw new FeedbackError("回饋送出失敗（GitHub 回應格式不符）");
  }
  return { number: data.number, url: data.html_url };
}
