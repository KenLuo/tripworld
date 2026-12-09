import { describe, expect, it, vi } from "vitest";

import { type Actor, assertCanSendFeedback, PermissionError } from "@/auth/permissions";

import {
  buildFeedbackIssue,
  createFeedbackIssue,
  DEFAULT_FEEDBACK_TYPE,
  FEEDBACK_MARKER,
  FEEDBACK_TYPES,
  type FeedbackContext,
  FeedbackError,
  feedbackConfigFromEnv,
  feedbackInputSchema,
  shouldAutoCloseFeedback,
} from "./feedback";

describe("回饋視窗自動關閉", () => {
  it("成功建立 issue 才自動關閉，失敗或尚未送出時不關", () => {
    expect(shouldAutoCloseFeedback({ kind: "done" })).toBe(true);
    expect(shouldAutoCloseFeedback({ kind: "error" })).toBe(false);
    expect(shouldAutoCloseFeedback(null)).toBe(false);
  });
});

describe("回饋類型的預設值", () => {
  it("預設是改善建議，且是有效的回饋類型", () => {
    expect(DEFAULT_FEEDBACK_TYPE).toBe("improvement");
    expect(FEEDBACK_TYPES[DEFAULT_FEEDBACK_TYPE].label).toBe("改善建議");
    expect(feedbackInputSchema.shape.type.safeParse(DEFAULT_FEEDBACK_TYPE).success).toBe(true);
  });
});

const input = {
  type: "bug" as const,
  description: "每日畫面的時段標題在手機上被切掉\n\n第二段說明",
  path: "/trips/123/days",
  viewport: { width: 393, height: 851 },
};

const context: FeedbackContext = {
  userAgent: "Mozilla/5.0 (Linux; Android 14) | test",
  commit: "abcdef1234567890",
  environment: "production",
  now: new Date("2026-12-09T09:30:00Z"),
};

describe("回饋的權限", () => {
  it("只有系統擁有者（管理者）可以送出回饋，行程擁有者角色不算", () => {
    const admin: Actor = { kind: "user", userId: "a", isAdmin: true };
    const family: Actor = { kind: "user", userId: "b", isAdmin: false };
    expect(() => assertCanSendFeedback(admin)).not.toThrow();
    expect(() => assertCanSendFeedback(family)).toThrow(PermissionError);
    expect(() => assertCanSendFeedback({ kind: "anonymous" })).toThrow(PermissionError);
    expect(() => assertCanSendFeedback({ kind: "guest", tripId: "t", revealFields: [] })).toThrow(PermissionError);
  });
});

describe("回饋內容的驗證", () => {
  it("描述去掉前後空白後不可空白", () => {
    const result = feedbackInputSchema.safeParse({ ...input, description: "   " });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe("請描述遇到的狀況或想要的改變");
  });

  it("頁面路徑必須是站內路徑，類型必須是三種之一", () => {
    expect(feedbackInputSchema.safeParse({ ...input, path: "https://evil.example" }).success).toBe(false);
    expect(feedbackInputSchema.safeParse({ ...input, type: "other" }).success).toBe(false);
    expect(feedbackInputSchema.safeParse(input).success).toBe(true);
  });
});

describe("整理成 issue", () => {
  it("標題用類型加第一行，內文附頁面、版本、環境、裝置、畫面、台灣時間與標記", () => {
    const issue = buildFeedbackIssue(input, context);
    expect(issue.title).toBe("[錯誤] 每日畫面的時段標題在手機上被切掉");
    expect(issue.body).toContain("第二段說明");
    expect(issue.body).toContain("| 頁面 | `/trips/123/days` |");
    expect(issue.body).toContain("| 版本 | `abcdef1` |");
    expect(issue.body).toContain("| 畫面 | 393×851 |");
    expect(issue.body).toContain("| 時間 | 2026-12-09 17:30（台灣） |");
    expect(issue.body).toContain("Android 14) \\| test");
    expect(issue.body.endsWith(FEEDBACK_MARKER)).toBe(true);
  });

  it("第一行太長時截斷並加上刪節號", () => {
    const issue = buildFeedbackIssue({ ...input, description: "長".repeat(80) }, context);
    expect(issue.title).toBe(`[錯誤] ${"長".repeat(60)}…`);
  });

  it("正式環境的回饋加上 ai:ready；其他環境不自動交給 AI", () => {
    expect(buildFeedbackIssue(input, context).labels).toEqual(["feedback", "type:bug", "env:production", "ai:ready"]);
    expect(buildFeedbackIssue({ ...input, type: "feature" }, { ...context, environment: "development" }).labels).toEqual([
      "feedback",
      "type:feature",
      "env:development",
    ]);
  });

  it("沒有版本與裝置資訊時標示未知", () => {
    const issue = buildFeedbackIssue(input, { ...context, commit: null, userAgent: null });
    expect(issue.body).toContain("| 版本 | （未知） |");
    expect(issue.body).toContain("| 裝置 | （未知） |");
  });
});

describe("設定", () => {
  it("權杖與 repo 都有才啟用；repo 沒有設定時用 Vercel 提供的資訊", () => {
    expect(feedbackConfigFromEnv({})).toBeNull();
    expect(feedbackConfigFromEnv({ GITHUB_FEEDBACK_TOKEN: "t" })).toBeNull();
    expect(feedbackConfigFromEnv({ GITHUB_FEEDBACK_TOKEN: "t", GITHUB_FEEDBACK_REPO: "a/b" })).toEqual({ token: "t", repo: "a/b" });
    expect(
      feedbackConfigFromEnv({ GITHUB_FEEDBACK_TOKEN: "t", VERCEL_GIT_REPO_OWNER: "o", VERCEL_GIT_REPO_SLUG: "r" }),
    ).toEqual({ token: "t", repo: "o/r" });
    expect(feedbackConfigFromEnv({ GITHUB_FEEDBACK_TOKEN: "t", GITHUB_FEEDBACK_REPO: "a/b/../c" })).toBeNull();
  });
});

describe("呼叫 GitHub", () => {
  const config = { token: "secret-token", repo: "owner/repo" };
  const issue = buildFeedbackIssue(input, context);

  it("送到該 repo 的 issues，帶權杖，回傳編號與網址", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ number: 42, html_url: "https://github.com/owner/repo/issues/42" }, { status: 201 }),
    );
    const result = await createFeedbackIssue(config, issue, fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ number: 42, url: "https://github.com/owner/repo/issues/42" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/owner/repo/issues");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret-token");
    expect(JSON.parse(init.body as string)).toEqual(issue);
  });

  it("GitHub 拒絕時的錯誤訊息只含狀態碼，不含權杖", async () => {
    const fetchImpl = vi.fn(async () => new Response("Bad credentials secret-token", { status: 401 }));
    const error = await createFeedbackIssue(config, issue, fetchImpl as unknown as typeof fetch).catch((e) => e);
    expect(error).toBeInstanceOf(FeedbackError);
    expect(error.message).toBe("回饋送出失敗（GitHub 回應 401）");
    expect(error.message).not.toContain("secret-token");
  });

  it("連不上 GitHub 時提示稍後再試", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(createFeedbackIssue(config, issue, fetchImpl as unknown as typeof fetch)).rejects.toThrow(
      "連不上 GitHub，請稍後再試",
    );
  });
});
