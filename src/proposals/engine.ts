import { and, desc, eq, inArray } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, proposals } from "@/db/schema";
import {
  addItem,
  addSegment,
  addTipSection,
  addVariant,
  getTripView,
  moveItem,
  moveSegment,
  removeItem,
  removeSegment,
  setSegmentNights,
  TripRuleError,
  undoProposal as undoProposalSteps,
  updateItem,
  updateSegment,
  updateTrip,
  updateVariant,
  upsertTripPlace,
  withinProposal,
} from "@/trip/core";

import { type Operation, operationsSchema, SKELETON_OPERATIONS } from "./operations";

// 提案引擎（T12）：AI 只能產出提案，採用時才經權限檢查與行程核心邏輯寫入。
//
// - 建立：格式與引用都檢查過才存；不合格的提案不存、不顯示。
// - 採用：可只採用其中幾項；同一個交易內依序套用，任何一項失敗就全部不套用。
// - 還原：採用後若沒有其他修改，可整批還原。

export class ProposalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProposalError";
  }
}

type Scope = (typeof proposals.$inferInsert)["scope"];

type User = Extract<Actor, { kind: "user" }>;

/** 檢查提案引用的城市段、天、版本、項目都屬於這趟行程，地點都已建立。 */
async function checkReferences(db: Db, tripId: string, operations: Operation[]) {
  const view = await getTripView(db, tripId);
  const segments = new Set(view.segments.map((s) => s.id));
  const days = new Set(view.segments.flatMap((s) => s.days.map((d) => d.id)));
  const variants = new Set(view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.map((v) => v.id))));
  const items = new Set([
    ...view.segments.flatMap((s) => s.days.flatMap((d) => d.variants.flatMap((v) => v.items.map((i) => i.id)))),
    ...view.unscheduled.map((i) => i.id),
  ]);
  const placeIds = new Set<string>();
  for (const op of operations) {
    if (op.op === "add_segment") placeIds.add(op.cityPlaceId);
    if (op.op === "upsert_trip_place") placeIds.add(op.placeId);
    if (op.op === "add_item" || op.op === "update_item") {
      const fields = op.op === "add_item" ? op.item : op.changes;
      if (fields.placeId) placeIds.add(fields.placeId);
      for (const pid of fields.choicePlaceIds ?? []) placeIds.add(pid);
    }
  }
  const knownPlaces = placeIds.size
    ? new Set(
        (await db.select({ id: places.id }).from(places).where(inArray(places.id, [...placeIds]))).map((p) => p.id),
      )
    : new Set<string>();

  const problems: string[] = [];
  operations.forEach((op, index) => {
    const missing = (what: string) => problems.push(`第 ${index + 1} 項：找不到${what}`);
    if ("segmentId" in op && !segments.has(op.segmentId)) missing("城市段");
    if ("dayId" in op && !days.has(op.dayId)) missing("這一天");
    if (op.op === "add_item" && op.variantId && !variants.has(op.variantId)) missing("版本");
    if (op.op === "move_item" && op.toVariantId && !variants.has(op.toVariantId)) missing("版本");
    if (op.op === "update_variant" && !variants.has(op.variantId)) missing("版本");
    if ("itemId" in op && !items.has(op.itemId)) missing("項目");
  });
  for (const placeId of placeIds) {
    if (!knownPlaces.has(placeId)) problems.push("引用的地點尚未建立");
  }
  return [...new Set(problems)];
}

/**
 * 建立提案。格式不符或引用不存在時丟出 ProposalError，不寫入資料庫。
 * 骨架階段（scope 為 trip）的提案只能包含城市段與行程本身的操作。
 */
export async function createProposal(
  db: Db,
  actor: Actor,
  tripId: string,
  input: { scope: Scope; prompt: string; summary: string; operations: unknown },
) {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  const parsed = operationsSchema.safeParse(input.operations);
  if (!parsed.success) {
    throw new ProposalError(`提案格式不符：${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("；")}`);
  }
  const operations = parsed.data;
  if (input.scope === "trip") {
    const extra = operations.find((op) => !SKELETON_OPERATIONS.has(op.op));
    if (extra) throw new ProposalError("骨架階段的提案只能調整城市段，不能包含每日項目");
  }
  if (!input.summary.trim()) throw new ProposalError("提案需要摘要");
  const problems = await checkReferences(db, tripId, operations);
  if (problems.length) throw new ProposalError(`提案引用的內容不存在：${problems.slice(0, 3).join("；")}`);

  const [row] = await db
    .insert(proposals)
    .values({
      tripId,
      requestedBy: (actor as User).userId,
      scope: input.scope,
      prompt: input.prompt.trim(),
      summary: input.summary.trim(),
      operations,
    })
    .returning({ id: proposals.id });
  return row.id;
}

async function proposalOf(db: Db, proposalId: string) {
  const [row] = await db.select().from(proposals).where(eq(proposals.id, proposalId));
  if (!row) throw new ProposalError("找不到這個提案");
  return row;
}

/** 依序套用一項操作；一律經由行程核心邏輯。 */
async function applyOperation(db: Db, tripId: string, actorId: string, op: Operation) {
  switch (op.op) {
    case "add_segment": {
      const segmentId = await addSegment(db, tripId, actorId, {
        cityPlaceId: op.cityPlaceId,
        nights: op.nights,
        atOrder: op.atOrder,
      });
      const { suggestedNightsMin, suggestedNightsMax, suggestionReason, arrival } = op;
      if (suggestedNightsMin ?? suggestedNightsMax ?? suggestionReason ?? arrival) {
        await updateSegment(db, tripId, actorId, segmentId, { suggestedNightsMin, suggestedNightsMax, suggestionReason, arrival });
      }
      return;
    }
    case "update_segment": {
      const { nights, ...rest } = op.changes;
      if (nights !== undefined) await setSegmentNights(db, tripId, actorId, op.segmentId, nights);
      if (Object.keys(rest).length) await updateSegment(db, tripId, actorId, op.segmentId, rest);
      return;
    }
    case "remove_segment":
      return removeSegment(db, tripId, actorId, op.segmentId);
    case "move_segment":
      return moveSegment(db, tripId, actorId, op.segmentId, op.toOrder);
    case "add_item":
      await addItem(db, tripId, actorId, { ...op.item, variantId: op.variantId ?? undefined, source: "ai" });
      return;
    case "update_item":
      return updateItem(db, tripId, actorId, op.itemId, { ...op.changes, source: "ai" });
    case "remove_item":
      return removeItem(db, tripId, actorId, op.itemId);
    case "move_item":
      return moveItem(db, tripId, actorId, op.itemId, op.toVariantId, op.order);
    case "add_variant":
      await addVariant(db, tripId, actorId, op.dayId, op.variant);
      return;
    case "update_variant":
      return updateVariant(db, tripId, actorId, op.variantId, op.changes);
    case "upsert_trip_place":
      await upsertTripPlace(db, tripId, {
        placeId: op.placeId,
        ...op.card,
        infoFetchedAt: op.card.infoFetchedAt ? new Date(op.card.infoFetchedAt) : undefined,
        source: "ai",
      });
      return;
    case "upsert_tip_section":
      await addTipSection(db, tripId, op.section);
      return;
    case "update_trip":
      return updateTrip(db, tripId, actorId, op.changes);
  }
}

/**
 * 採用提案中的幾項操作（以索引指定，從 0 起算）。全部在同一個交易內套用，
 * 任何一項違反行程規則就全部取消，提案維持待決定。
 */
export async function acceptProposal(db: Db, actor: Actor, proposalId: string, indexes: readonly number[]) {
  const proposal = await proposalOf(db, proposalId);
  await assertCanOnTrip(db, actor, proposal.tripId, "trip.edit");
  if (proposal.status !== "pending") throw new ProposalError("這個提案已經決定過了");
  const operations = operationsSchema.parse(proposal.operations);
  const chosen = [...new Set(indexes)].sort((a, b) => a - b);
  if (chosen.length === 0) throw new ProposalError("請至少勾選一項");
  if (chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= operations.length)) {
    throw new ProposalError("勾選的項目不存在");
  }
  const actorId = (actor as User).userId;

  await db.transaction(async (tx) => {
    // 交易物件與 db 介面相同；核心邏輯在交易內以儲存點進行。
    const txDb = tx as unknown as Db;
    await withinProposal(proposalId, async () => {
      for (const index of chosen) {
        try {
          await applyOperation(txDb, proposal.tripId, actorId, operations[index]);
        } catch (error) {
          if (error instanceof TripRuleError) throw new ProposalError(`第 ${index + 1} 項無法套用：${error.message}`);
          throw error;
        }
      }
    });
    await tx
      .update(proposals)
      .set({
        status: chosen.length === operations.length ? "accepted" : "partially_accepted",
        acceptedOperations: chosen,
        decidedBy: actorId,
        decidedAt: new Date(),
      })
      .where(and(eq(proposals.id, proposalId), eq(proposals.status, "pending")));
  });
}

export async function rejectProposal(db: Db, actor: Actor, proposalId: string) {
  const proposal = await proposalOf(db, proposalId);
  await assertCanOnTrip(db, actor, proposal.tripId, "trip.edit");
  if (proposal.status !== "pending") throw new ProposalError("這個提案已經決定過了");
  await db
    .update(proposals)
    .set({ status: "rejected", decidedBy: (actor as User).userId, decidedAt: new Date() })
    .where(eq(proposals.id, proposalId));
}

/** 整批還原已採用的提案。提案之後若有其他修改，則不允許（可逐步還原）。 */
export async function undoAcceptedProposal(db: Db, actor: Actor, proposalId: string) {
  const proposal = await proposalOf(db, proposalId);
  await assertCanOnTrip(db, actor, proposal.tripId, "trip.edit");
  if (proposal.status !== "accepted" && proposal.status !== "partially_accepted") {
    throw new ProposalError("只有已採用的提案可以還原");
  }
  if (proposal.undoneAt) throw new ProposalError("這個提案已經還原過了");
  try {
    await undoProposalSteps(db, proposal.tripId, proposalId);
  } catch (error) {
    if (error instanceof TripRuleError) throw new ProposalError(error.message);
    throw error;
  }
  await db.update(proposals).set({ undoneAt: new Date() }).where(eq(proposals.id, proposalId));
}

export async function listProposals(db: Db, actor: Actor, tripId: string) {
  await assertCanOnTrip(db, actor, tripId, "trip.view");
  const rows = await db
    .select()
    .from(proposals)
    .where(eq(proposals.tripId, tripId))
    .orderBy(desc(proposals.createdAt), desc(proposals.id));
  // 存進資料庫前已驗證過；讀出時再驗證一次，萬一資料被改壞就不顯示。
  return rows.flatMap((row) => {
    const parsed = operationsSchema.safeParse(row.operations);
    return parsed.success ? [{ ...row, operations: parsed.data }] : [];
  });
}

export type ProposalRow = Awaited<ReturnType<typeof listProposals>>[number];
