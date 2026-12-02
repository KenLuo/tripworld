"use client";

import { useState, useTransition } from "react";

import type { UsageTotals } from "@/ai/usage-types";
import type { Change } from "@/proposals/describe";

import type { ActionResult } from "../../action-utils";
import { usageText } from "../../format";
import { requestSkeletonAction } from "../../ai-actions";
import { acceptProposalAction, rejectProposalAction, undoProposalAction } from "./actions";

type ProposalView = {
  id: string;
  scope: string;
  prompt: string;
  summary: string;
  status: "pending" | "accepted" | "partially_accepted" | "rejected";
  createdAt: string;
  decidedAt: string | null;
  undoneAt: string | null;
  acceptedOperations: number[];
  changes: (Change & { undoable: boolean })[];
  /** 產生這份提案的 AI 用量；只有擁有者看得到，其他人為 null。 */
  usage: UsageTotals | null;
};

const ACTION_STYLE: Record<Change["action"], { label: string; className: string }> = {
  add: { label: "新增", className: "bg-ok/15 text-ok" },
  change: { label: "修改", className: "bg-brand/15 text-brand" },
  remove: { label: "移除", className: "bg-danger/15 text-danger" },
  move: { label: "移動", className: "bg-paper text-muted" },
};

const STATUS_LABEL = {
  pending: "待決定",
  accepted: "已採用",
  partially_accepted: "部分採用",
  rejected: "已拒絕",
} as const;

const when = (iso: string) => new Date(iso).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function ProposalList({
  tripId,
  proposals,
  canDecide,
  canAskAlternative,
}: {
  tripId: string;
  proposals: ProposalView[];
  canDecide: boolean;
  canAskAlternative: boolean;
}) {
  const [feedback, setFeedback] = useState<ActionResult>({});
  const [pending, startTransition] = useTransition();
  const act = (request: () => Promise<ActionResult>) =>
    startTransition(async () => setFeedback(await request()));

  const open = proposals.filter((p) => p.status === "pending");
  const decided = proposals.filter((p) => p.status !== "pending");

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h2 className="font-display text-2xl">AI 提案</h2>
        <p className="mt-1 text-sm text-muted">
          AI 不會直接改行程，只會提出變更。看過差異、勾選要採用的項目後才會寫入；採用後還可以整批還原。
        </p>
      </div>
      {canAskAlternative && (
        <button
          type="button"
          disabled={pending}
          onClick={() => act(() => requestSkeletonAction(tripId, { alternative: true }))}
          className="btn-ghost self-start text-sm"
        >
          {pending ? "AI 規劃中，約需半分鐘…" : "換一種城市與天數的分配"}
        </button>
      )}
      {feedback.error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {feedback.error}
        </p>
      )}
      {feedback.message && <p className="rounded-2xl bg-card p-3 text-sm text-muted" data-testid="proposal-feedback">{feedback.message}</p>}

      {open.length === 0 && decided.length === 0 && (
        <div className="rounded-3xl border border-dashed border-line p-10 text-center text-muted">
          目前沒有提案。之後可以請 AI 幫忙分配城市天數或安排每日行程。
        </div>
      )}

      {open.map((proposal) => (
        <PendingProposal key={proposal.id} proposal={proposal} canDecide={canDecide} busy={pending} act={act} />
      ))}

      {decided.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-muted">已決定</h3>
          {decided.map((proposal) => (
            <article key={proposal.id} id={`proposal-${proposal.id}`} className="rounded-3xl border border-line bg-card p-5" data-testid="decided-proposal">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{proposal.summary}</p>
                <span className="text-xs text-muted">
                  {STATUS_LABEL[proposal.status]}
                  {proposal.decidedAt && `・${when(proposal.decidedAt)}`}
                  {proposal.undoneAt && "・已整批還原"}
                </span>
              </div>
              {proposal.usage && (
                <p className="mt-1 text-xs text-muted" data-testid="proposal-usage">
                  AI 用量：{usageText(proposal.usage)}
                </p>
              )}
              <ul className="mt-3 flex flex-col gap-1.5 text-sm">
                {proposal.changes.map((change, index) => (
                  <li key={index} className={proposal.acceptedOperations.includes(index) ? "" : "text-muted line-through"}>
                    {change.text}
                  </li>
                ))}
              </ul>
              {canDecide && proposal.status !== "rejected" && !proposal.undoneAt && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm("整批還原這個提案帶來的修改？")) act(() => undoProposalAction(proposal.id));
                  }}
                  className="btn-ghost mt-4 text-sm"
                >
                  整批還原
                </button>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

function PendingProposal({
  proposal,
  canDecide,
  busy,
  act,
}: {
  proposal: ProposalView;
  canDecide: boolean;
  busy: boolean;
  act: (request: () => Promise<ActionResult>) => void;
}) {
  const [chosen, setChosen] = useState<number[]>(proposal.changes.map((_, i) => i));
  const toggle = (index: number) =>
    setChosen((list) => (list.includes(index) ? list.filter((i) => i !== index) : [...list, index].sort((a, b) => a - b)));

  return (
    <article id={`proposal-${proposal.id}`} className="flex scroll-mt-4 flex-col gap-4 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft sm:p-6" data-testid="pending-proposal">
      <div>
        <p className="text-xs text-muted">
          {STATUS_LABEL[proposal.status]}・{when(proposal.createdAt)}
          {proposal.prompt && `・你問：「${proposal.prompt}」`}
        </p>
        <h3 className="mt-1 font-display text-xl">{proposal.summary}</h3>
        {proposal.usage && (
          <p className="mt-1 text-xs text-muted" data-testid="proposal-usage">
            AI 用量：{usageText(proposal.usage)}
          </p>
        )}
      </div>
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
                    {change.after && <span className="text-ink">{change.after}</span>}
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
          <button type="button" disabled={busy} onClick={() => act(() => rejectProposalAction(proposal.id))} className="btn-ghost text-sm">
            全部拒絕
          </button>
          <button
            type="button"
            disabled={busy || chosen.length === 0}
            onClick={() => act(() => acceptProposalAction(proposal.id, chosen))}
            className="btn-primary text-sm"
          >
            採用勾選的 {chosen.length} 項
          </button>
        </div>
      )}
    </article>
  );
}
