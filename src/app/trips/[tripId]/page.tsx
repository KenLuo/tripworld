import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTripPage } from "@/trip/read";
import { tripTravelDates } from "@/trip/travel";

import { TripHero } from "../trip-hero";
import { AiSkeletonForm } from "./ai-skeleton-form";
import { Members } from "./members";
import { SegmentEditor } from "./segment-editor";
import { TravelEditor } from "./travel-editor";

export default function TripPage({ params }: PageProps<"/trips/[tripId]">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <TripContent params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function TripContent({ params }: { params: PageProps<"/trips/[tripId]">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const page = await getTripPage(getDb(), actor, tripId);
  if (!page) notFound();

  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="segments" />
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <SegmentEditor
          tripId={page.trip.id}
          startDate={page.trip.startDate}
          timezone={page.trip.timezone}
          canEdit={page.access.canEdit}
          segments={page.segments}
          unscheduledCount={page.unscheduledCount}
          sidebar={
            <>
              <TravelEditor
                tripId={page.trip.id}
                travel={{
                  originAirport: page.trip.originAirport,
                  arriveOffsetDays: page.trip.arriveOffsetDays,
                  homeOffsetDays: page.trip.homeOffsetDays,
                  outboundNote: page.trip.outboundNote,
                  returnNote: page.trip.returnNote,
                }}
                dates={tripTravelDates(page.trip)}
                canEdit={page.access.canEdit}
              />
              {page.access.canUseAi && (
                <AiSkeletonForm
                  tripId={page.trip.id}
                  totalNights={page.trip.totalNights}
                  cities={page.segments.map((s) => s.city.name)}
                />
              )}
              {page.access.canManageMembers && <Members tripId={page.trip.id} members={page.members} />}
            </>
          }
        />
      </div>
    </>
  );
}
