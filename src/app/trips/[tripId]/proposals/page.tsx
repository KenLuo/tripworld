import { inArray } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { usageByProposal } from "@/ai/usage";
import { getTripAccess } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { places } from "@/db/schema";
import { describeOperation } from "@/proposals/describe";
import { listProposals } from "@/proposals/engine";
import { NOT_UNDOABLE } from "@/proposals/operations";
import { getDescribeContext, getTripPage } from "@/trip/read";

import { TripHero } from "../../trip-hero";
import { ProposalList } from "./proposal-list";

export default function ProposalsPage({ params }: PageProps<"/trips/[tripId]/proposals">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: PageProps<"/trips/[tripId]/proposals">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const db = getDb();
  const page = await getTripPage(db, actor, tripId);
  if (!page) notFound();
  const access = await getTripAccess(db, actor, tripId);
  const rows = await listProposals(db, actor, tripId);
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
  const proposals = rows.map((row) => ({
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

  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="proposals" />
      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <ProposalList
          tripId={tripId}
          proposals={proposals}
          canDecide={access.can("trip.edit")}
          canAskAlternative={access.can("trip.useAi") && rows.some((r) => r.scope === "trip")}
        />
      </div>
    </>
  );
}
