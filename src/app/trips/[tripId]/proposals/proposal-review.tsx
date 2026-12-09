"use client";

import { useState } from "react";

import type { Change } from "@/proposals/describe";

import { LinkedText } from "../../../_ui/linked-text";
import { usageText, zonedMonthDayTime } from "../../format";
import type { ProposalView } from "./view";

// 一份待決定的提案：逐項勾選後採用或全部拒絕。「AI 提案」分頁與卡片上的 AI 諮詢共用。

const ACTION_STYLE: Record<Change["action"], { label: string; className: string }> = {
  add: { label: "新增", className: "bg-ok/15 text-ok" },
  change: { label: "修改", className: "bg-brand/15 text-brand" },
  remove: { label: "移除", className: "bg-danger/15 text-danger" },
  move: { label: "移動", className: "bg-paper text-muted" },
};

export const STATUS_LABEL = {
  pending: "待決定",
  accepted: "已採用",
  partially_accepted: "部分採用",
  rejected: "已拒絕",
} as const;

/** 提案的時間，以行程時區顯示（伺服器繪製與瀏覽器一致）。 */
export const when = (iso: string, timezone: string) => zonedMonthDayTime(iso, timezone);

export function ProposalReview({
  proposal,
  timezone,
  canDecide,
  busy,
  onAccept,
  onReject,
  compact = false,
}: {
  proposal: ProposalView;
  /** 行程的時區，時間依它顯示。 */
  timezone: string;
  canDecide: boolean;
  busy: boolean;
  onAccept: (indexes: number[]) => void;
  onReject: () => void;
  /** 卡片內顯示：較精簡、不顯示時間與提問。 */
  compact?: boolean;
}) {
  const [chosen, setChosen] = useState<number[]>(proposal.changes.map((_, i) => i));
  const toggle = (index: number) =>
    setChosen((list) => (list.includes(index) ? list.filter((i) => i !== index) : [...list, index].sort((a, b) => a - b)));
  const all = chosen.length === proposal.changes.length;

  return (
    <article
      id={`proposal-${proposal.id}`}
      className={`flex scroll-mt-4 flex-col gap-4 rounded-3xl border border-brand/40 bg-card shadow-soft ${compact ? "p-4" : "p-5 sm:p-6"}`}
      data-testid="pending-proposal"
    >
      <div>
        {!compact && (
          <p className="text-xs text-muted">
            {STATUS_LABEL[proposal.status]}・{when(proposal.createdAt, timezone)}
            {proposal.prompt && `・你問：「${proposal.prompt}」`}
          </p>
        )}
        <h3 className={`mt-1 font-display ${compact ? "text-lg" : "text-xl"}`}>{proposal.summary}</h3>
        {proposal.usage && (
          <p className="mt-1 text-xs text-muted" data-testid="proposal-usage">
            AI 用量：{usageText(proposal.usage)}
          </p>
        )}
      </div>
      {proposal.changes.length > 1 && canDecide && (
        <button
          type="button"
          className="self-start text-xs text-muted underline underline-offset-2 hover:text-ink"
          onClick={() => setChosen(all ? [] : proposal.changes.map((_, i) => i))}
        >
          {all ? "全部取消勾選" : "全選"}
        </button>
      )}
      <ol className="flex flex-col gap-2">
        {proposal.changes.map((change, index) => (
          <li key={index}>
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-paper/60 p-3 hover:border-muted">
              <input
                type="checkbox"
                checked={chosen.includes(index)}
                onChange={() => toggle(index)}
                disabled={!canDecide}
                className="mt-1 h-4 w-4 accent-[var(--brand)]"
                aria-label={`採用第 ${index + 1} 項`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${ACTION_STYLE[change.action].className}`}>
                    {ACTION_STYLE[change.action].label}
                  </span>
                  <span data-testid="change-text">{change.text}</span>
                </span>
                {(change.before || change.after) && (
                  <span className="mt-1 block text-sm text-muted">
                    {change.before && <span className="line-through">{change.before}</span>}
                    {change.before && change.after && " → "}
                    {change.after && <LinkedText text={change.after} className="text-ink" />}
                  </span>
                )}
                {!change.undoable && <span className="mt-1 block text-xs text-muted">這一項採用後不能還原</span>}
              </span>
            </label>
          </li>
        ))}
      </ol>
      {canDecide && (
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={onReject} className="btn-ghost text-sm">
            全部拒絕
          </button>
          <button type="button" disabled={busy || chosen.length === 0} onClick={() => onAccept(chosen)} className="btn-primary text-sm">
            {all ? `全部採用（${chosen.length} 項）` : `採用勾選的 ${chosen.length} 項`}
          </button>
        </div>
      )}
    </article>
  );
}
