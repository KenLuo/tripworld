"use server";

import { refresh } from "next/cache";

import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { acceptProposal, ProposalError, rejectProposal, undoAcceptedProposal } from "@/proposals/engine";

import type { AcceptResult, ActionResult } from "../../action-utils";

// 提案的決定：權限由提案引擎經權限模組檢查（trip.edit），寫入經行程核心邏輯。

async function run(work: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const message = await work();
    refresh();
    return message ? { message } : {};
  } catch (error) {
    if (error instanceof ProposalError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

/** 採用勾選的幾項；回報變動的日子與項目，畫面據此跳到第一個有變動的日子並標示。 */
export async function acceptProposalAction(proposalId: string, indexes: number[]): Promise<AcceptResult> {
  try {
    const outcome = await acceptProposal(getDb(), await getActor(), proposalId, indexes);
    refresh();
    return { message: `已採用 ${indexes.length} 項`, outcome };
  } catch (error) {
    if (error instanceof ProposalError || error instanceof PermissionError) return { error: error.message };
    throw error;
  }
}

export async function rejectProposalAction(proposalId: string) {
  return run(async () => {
    await rejectProposal(getDb(), await getActor(), proposalId);
    return "已拒絕這個提案";
  });
}

export async function undoProposalAction(proposalId: string) {
  return run(async () => {
    await undoAcceptedProposal(getDb(), await getActor(), proposalId);
    return "已整批還原";
  });
}
