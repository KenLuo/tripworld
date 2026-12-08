import { inArray } from "drizzle-orm";

import { usageByProposal } from "@/ai/usage";
import type { UsageTotals } from "@/ai/usage-types";
import { type Actor, getTripAccess } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import { type Change, describeOperation } from "@/proposals/describe";
import { listProposals } from "@/proposals/engine";
import { NOT_UNDOABLE } from "@/proposals/operations";
import { getDescribeContext } from "@/trip/read";

// 提案在畫面上的樣子（差異說明、用量），「AI 提案」分頁與卡片上的 AI 諮詢共用。

export type ProposalView = {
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

/** 這趟行程的提案（可只取一份），附差異說明。需要檢視權限。 */
export async function proposalViews(db: Db, actor: Actor, tripId: string, onlyId?: string): Promise<ProposalView[]> {
  const access = await getTripAccess(db, actor, tripId);
  const rows = (await listProposals(db, actor, tripId)).filter((r) => !onlyId || r.id === onlyId);
  const { context, placeIds } = await getDescribeContext(db, tripId);

  // 差異說明需要的地點名稱：行程內的地點加上提案引用的地點。
  for (const row of rows) {
    for (const op of row.operations) {
      if (op.op === "add_segment") placeIds.add(op.cityPlaceId);
      if (op.op === "upsert_trip_place") placeIds.add(op.placeId);
      if (op.op === "add_item" && op.item.placeId) placeIds.add(op.item.placeId);
      if (op.op === "update_item" && op.changes.placeId) placeIds.add(op.changes.placeId);
    }
  }
  if (placeIds.size) {
    const named = await db.select({ id: places.id, name: places.name }).from(places).where(inArray(places.id, [...placeIds]));
    for (const p of named) context.places[p.id] = { name: p.name };
  }

  // AI 用量只給擁有者（可使用 AI 的人）看。
  const usage = access.can("trip.useAi") ? await usageByProposal(db, rows.map((r) => r.id)) : new Map();
  return rows.map((row) => ({
    id: row.id,
    scope: row.scope,
    prompt: row.prompt,
    summary: row.summary,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    undoneAt: row.undoneAt?.toISOString() ?? null,
    acceptedOperations: row.acceptedOperations ?? [],
    changes: row.operations.map((op) => ({ ...describeOperation(op, context), undoable: !NOT_UNDOABLE.has(op.op) })),
    usage: usage.get(row.id) ?? null,
  }));
}
