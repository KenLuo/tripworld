"use client";

import { useState, useTransition } from "react";

import { BusyOverlay } from "../../../_ui/busy-overlay";
import type { AcceptResult } from "../../action-utils";
import { requestSkeletonAction } from "../../ai-actions";
import { usageText } from "../../format";
import { useAfterAccept } from "../highlight";
import { acceptProposalAction, rejectProposalAction, undoProposalAction } from "./actions";
import { ProposalReview, STATUS_LABEL, when } from "./proposal-review";
import type { ProposalView } from "./view";

const AI_WAIT = {
  message: "AI 規劃中，約需半分鐘…",
  hint: "完成前請先不要離開這一頁",
};

export function ProposalList({
  tripId,
  timezone,
  proposals,
  canDecide,
  canAskAlternative,
}: {
  tripId: string;
  timezone: string;
  proposals: ProposalView[];
  canDecide: boolean;
  canAskAlternative: boolean;
}) {
  const [feedback, setFeedback] = useState<AcceptResult>({});
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState(false);
  const afterAccept = useAfterAccept(tripId);
  const act = (request: () => Promise<AcceptResult>) =>
    startTransition(async () => {
      const result = await request();
      setFeedback(result);
      // 採用後跳到第一個有變動的日子並標示。
      if (!result.error) afterAccept(result.outcome);
    });

  const open = proposals.filter((p) => p.status === "pending");
  const decided = proposals.filter((p) => p.status !== "pending");

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h2 className="font-display text-2xl">AI 提案</h2>
        <p className="mt-1 text-sm text-muted">
          第一次排（原本空白的日子、還沒有景點卡的地點）AI 會直接採用；會改到既有內容的提案，看過差異、勾選後才會寫入。採用後都可以整批還原。
        </p>
      </div>
      {canAskAlternative && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setAsking(true);
            act(async () => {
              try {
                return await requestSkeletonAction(tripId, { alternative: true });
              } finally {
                setAsking(false);
              }
            });
          }}
          className="btn-ghost self-start text-sm"
        >
          換一種城市與天數的分配
        </button>
      )}
      <BusyOverlay show={asking && pending} message={AI_WAIT.message} hint={AI_WAIT.hint} />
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
        <ProposalReview
          key={proposal.id}
          proposal={proposal}
          timezone={timezone}
          canDecide={canDecide}
          busy={pending}
          onAccept={(indexes) => act(() => acceptProposalAction(proposal.id, indexes))}
          onReject={() => act(() => rejectProposalAction(proposal.id))}
        />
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
                  {proposal.decidedAt && `・${when(proposal.decidedAt, timezone)}`}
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
