import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { aiQuotaLeft, getDailyBatchView, planDailyBatch } from "@/ai/daily-batch";
import { getTripAccess } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTripPage } from "@/trip/read";

import { TripHero } from "../../trip-hero";
import { DailyBatchPanel } from "./daily-batch-panel";
import { ProposalList } from "./proposal-list";
import { proposalViews } from "./view";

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
  const proposals = await proposalViews(db, actor, tripId);

  // 一鍵排每日行程只給可以使用 AI 的人（擁有者）。
  const aiUser = actor.kind === "user" && access.can("trip.useAi") ? actor : null;
  const batch = aiUser ? await getDailyBatchView(db, aiUser, tripId) : null;
  const quota = aiUser ? await aiQuotaLeft(db, aiUser.userId) : null;
  const plan = aiUser ? await planDailyBatch(db, tripId) : null;

  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="proposals" />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
        {quota && (
          <DailyBatchPanel
            tripId={tripId}
            batch={batch}
            segmentCount={page.segments.length}
            partCount={plan?.parts.length ?? 0}
            dayCount={plan?.days ?? 0}
            quotaLeft={quota.left}
          />
        )}
        <ProposalList
          tripId={tripId}
          timezone={page.trip.timezone}
          proposals={proposals}
          canDecide={access.can("trip.edit")}
          canAskAlternative={access.can("trip.useAi") && proposals.some((r) => r.scope === "trip")}
        />
      </div>
    </>
  );
}
