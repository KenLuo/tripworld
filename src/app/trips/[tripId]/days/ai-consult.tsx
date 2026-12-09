"use client";

import { useState, useTransition } from "react";

import type { AcceptOutcome } from "@/proposals/engine";

import { BusyOverlay } from "../../../_ui/busy-overlay";
import { requestItemConsultAction } from "../../ai-actions";
import { acceptProposalAction, rejectProposalAction } from "../proposals/actions";
import { ProposalReview } from "../proposals/proposal-review";
import type { ProposalView } from "../proposals/view";

// 每張卡片的 AI 諮詢：說想怎麼改，AI 以整趟行程為背景提出調整（天數不變只改這一項，天數改變則通盤調整）。
// 這是修改既有內容，所以 AI 的建議直接顯示在卡片下方，勾選確認後才寫入。
export function AiConsult({
  tripId,
  timezone,
  itemId,
  title,
  onClose,
  onAccepted,
}: {
  tripId: string;
  timezone: string;
  itemId: string;
  title: string;
  onClose: () => void;
  onAccepted: (outcome: AcceptOutcome | undefined, message?: string) => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ProposalView | null>(null);
  const [asking, startAsking] = useTransition();
  const [deciding, startDeciding] = useTransition();

  if (proposal) {
    return (
      <div className="mt-2 flex flex-col gap-2" aria-label={`AI 對「${title}」的建議`}>
        <ProposalReview
          compact
          proposal={proposal}
          timezone={timezone}
          canDecide
          busy={deciding}
          onAccept={(indexes) =>
            startDeciding(async () => {
              const result = await acceptProposalAction(proposal.id, indexes);
              if (result.error) setError(result.error);
              else {
                onAccepted(result.outcome, result.message);
                onClose();
              }
            })
          }
          onReject={() =>
            startDeciding(async () => {
              const result = await rejectProposalAction(proposal.id);
              if (result.error) setError(result.error);
              else onClose();
            })
          }
        />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      className="mt-2 flex flex-col gap-2 rounded-2xl border border-brand/40 bg-paper p-3"
      aria-label={`問 AI：${title}`}
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startAsking(async () => {
          const result = await requestItemConsultAction(tripId, itemId, instruction);
          if (result.error) setError(result.error);
          else if (result.proposal) setProposal(result.proposal);
        });
      }}
    >
      <textarea
        className="field min-h-16 text-sm"
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        placeholder="例如：改成下午去、換一家附近的餐廳、這裡想多待一天"
        aria-label={`想怎麼調整「${title}」`}
        required
        autoFocus
      />
      <p className="text-xs text-muted">天數不變只會調整這一項；要增減天數時，AI 會依整趟行程通盤調整。建議會顯示在這裡，確認後才寫入。</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-ghost text-sm">
          取消
        </button>
        <button type="submit" disabled={asking} className="btn-primary text-sm">
          請 AI 建議
        </button>
      </div>
      <BusyOverlay show={asking} message={`AI 思考「${title}」怎麼調整中…`} hint="約需半分鐘，完成前請先不要離開這一頁" />
    </form>
  );
}
