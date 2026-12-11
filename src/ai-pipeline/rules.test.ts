import { describe, expect, it } from "vitest";

import {
  dailyCapMarker,
  forbiddenChanges,
  issueBranch,
  issueFromBranch,
  LABELS,
  LIMITS,
  mentionsClaude,
  needsSync,
  pendingPrCount,
  pickNext,
  type QueueItem,
  taiwanMidnightUtc,
} from "./rules";

function item(number: number, labels: string[], extra: Partial<QueueItem> = {}): QueueItem {
  return { number, isPr: false, draft: false, labels, queuedAt: `2026-12-09T0${number % 10}:00:00Z`, ...extra };
}
const pr = (number: number, labels: string[], extra: Partial<QueueItem> = {}) => item(number, labels, { isPr: true, ...extra });

describe("AI 修改範圍", () => {
  it("禁改清單內的檔案與資料夾都會被抓出來", () => {
    expect(
      forbiddenChanges([
        "src/app/trips/page.tsx",
        "src/db/schema.ts",
        "drizzle/0012_x.sql",
        "src/auth/permissions.ts",
        "src/places/service.ts",
        ".github/workflows/ci.yml",
        "package.json",
        "package-lock.json",
        "vercel.json",
        "CLAUDE.md",
        "AGENTS.md",
        "src/ai-pipeline/rules.ts",
        "scripts/ai-guard.ts",
      ]),
    ).toEqual([
      "src/db/schema.ts",
      "drizzle/0012_x.sql",
      "src/auth/permissions.ts",
      "src/places/service.ts",
      ".github/workflows/ci.yml",
      "package.json",
      "package-lock.json",
      "vercel.json",
      "CLAUDE.md",
      "AGENTS.md",
      "src/ai-pipeline/rules.ts",
      "scripts/ai-guard.ts",
    ]);
  });

  it("名稱相近但不在清單內的檔案不受影響", () => {
    expect(forbiddenChanges(["src/db/rules.ts", "src/placesx/a.ts", "docs/CLAUDE.md", "scripts/seed.ts", "e2e/days.spec.ts"])).toEqual([]);
  });
});

describe("佇列調度", () => {
  it("已有工作進行中時不啟動新的", () => {
    expect(pickNext({ items: [item(1, [LABELS.working]), item(2, [LABELS.queued])], runsToday: 0 })).toEqual({
      action: "wait",
      reason: "已有 AI 工作進行中",
    });
  });

  it("今天達到安全上限時不啟動，並標明是被每日上限擋住", () => {
    expect(pickNext({ items: [item(2, [LABELS.queued])], runsToday: LIMITS.dailyRuns })).toEqual({
      action: "wait",
      reason: `今天已達每日安全上限 ${LIMITS.dailyRuns} 次`,
      dailyCap: true,
    });
    expect(pickNext({ items: [item(2, [LABELS.queued])], runsToday: LIMITS.dailyRuns - 1 }).action).toBe("dispatch");
  });

  it("佇列是空的時候，即使達到每日上限也不算被擋住", () => {
    expect(pickNext({ items: [], runsToday: LIMITS.dailyRuns })).toEqual({ action: "wait", reason: "佇列是空的" });
  });

  it("每日上限的標記依台灣日期換日", () => {
    expect(dailyCapMarker(new Date("2026-12-09T15:59:00Z"))).toBe("<!-- ai-daily-cap:2026-12-09 -->");
    expect(dailyCapMarker(new Date("2026-12-09T16:00:00Z"))).toBe("<!-- ai-daily-cap:2026-12-10 -->");
  });

  it("先進先出；修改既有 PR 優先於新 issue", () => {
    expect(pickNext({ items: [item(5, [LABELS.queued]), item(3, [LABELS.queued])], runsToday: 0 })).toEqual({
      action: "dispatch",
      number: 3,
      mode: "new",
    });
    expect(pickNext({ items: [item(3, [LABELS.queued]), pr(8, [LABELS.pr, LABELS.queued])], runsToday: 0 })).toEqual({
      action: "dispatch",
      number: 8,
      mode: "revise",
    });
  });

  it("待驗收 PR 達 5 個時新 issue 排隊，但修改既有 PR 照常進行", () => {
    const pending = [11, 12, 13, 14, 15].map((n) => pr(n, [LABELS.pr]));
    expect(pickNext({ items: [...pending, item(3, [LABELS.queued])], runsToday: 0 })).toEqual({
      action: "wait",
      reason: "待驗收的 AI PR 已有 5 個，達上限 5",
    });
    expect(pickNext({ items: [...pending, pr(16, [LABELS.pr, LABELS.queued])], runsToday: 0 }).action).toBe("dispatch");
  });

  it("Draft 與失敗的 PR 不佔待驗收名額", () => {
    expect(
      pendingPrCount([
        pr(1, [LABELS.pr]),
        pr(2, [LABELS.pr], { draft: true }),
        pr(3, [LABELS.pr, LABELS.failed]),
        pr(4, []),
        item(5, [LABELS.pr]),
      ]),
    ).toBe(1);
  });

  it("佇列空的時候不啟動", () => {
    expect(pickNext({ items: [item(1, [LABELS.needsOwner])], runsToday: 0 })).toEqual({ action: "wait", reason: "佇列是空的" });
  });
});

describe("其他", () => {
  it("台灣日期的 0 點換算成 UTC", () => {
    expect(taiwanMidnightUtc(new Date("2026-12-09T15:59:00Z")).toISOString()).toBe("2026-12-08T16:00:00.000Z");
    expect(taiwanMidnightUtc(new Date("2026-12-09T16:00:00Z")).toISOString()).toBe("2026-12-09T16:00:00.000Z");
  });

  it("留言提到 @claude 才算", () => {
    expect(mentionsClaude("@claude 再試一次")).toBe(true);
    expect(mentionsClaude("麻煩 @Claude 改成藍色")).toBe(true);
    expect(mentionsClaude("寄到 a@claude.com")).toBe(false);
    expect(mentionsClaude(null)).toBe(false);
  });

  it("分支名稱與 issue 編號互換", () => {
    expect(issueBranch(42)).toBe("ai/issue-42");
    expect(issueFromBranch("ai/issue-42")).toBe(42);
    expect(issueFromBranch("claude/other")).toBeNull();
  });

  it("與 main 衝突的 PR 先同步，優先於退回修改與新 issue", () => {
    expect(
      pickNext({
        items: [item(3, [LABELS.queued]), pr(8, [LABELS.pr, LABELS.queued]), pr(9, [LABELS.pr, LABELS.sync])],
        runsToday: 0,
      }),
    ).toEqual({ action: "dispatch", number: 9, mode: "sync" });
  });

  it("同步也受每日上限限制", () => {
    expect(pickNext({ items: [pr(9, [LABELS.pr, LABELS.sync])], runsToday: LIMITS.dailyRuns }).action).toBe("wait");
  });
});

describe("自動同步 main", () => {
  const base = { draft: false, labels: [LABELS.pr], mergeableState: "dirty" as string | null };
  it("等待驗收、與 main 衝突的 AI PR 需要同步", () => {
    expect(needsSync(base)).toBe(true);
  });
  it("沒有衝突、還在計算、Draft、失敗或已在處理中的不同步", () => {
    expect(needsSync({ ...base, mergeableState: "clean" })).toBe(false);
    expect(needsSync({ ...base, mergeableState: "blocked" })).toBe(false);
    expect(needsSync({ ...base, mergeableState: null })).toBe(false);
    expect(needsSync({ ...base, draft: true })).toBe(false);
    for (const label of [LABELS.failed, LABELS.needsOwner, LABELS.queued, LABELS.working, LABELS.sync]) {
      expect(needsSync({ ...base, labels: [LABELS.pr, label] })).toBe(false);
    }
    expect(needsSync({ ...base, labels: [] })).toBe(false);
  });
});
