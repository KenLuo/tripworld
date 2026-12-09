import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { listTripArrangements } from "@/bookings/bookings";
import { getDb } from "@/db/client";
import { getTripDays, getTripRecords } from "@/trip/read";

import { TripHero } from "../../trip-hero";
import { DaysView } from "./days-view";

export default function DaysPage({ params, searchParams }: PageProps<"/trips/[tripId]/days">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-7xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <DaysContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function DaysContent({
  params,
  searchParams,
}: {
  params: PageProps<"/trips/[tripId]/days">["params"];
  searchParams: PageProps<"/trips/[tripId]/days">["searchParams"];
}) {
  const [{ tripId }, query] = await Promise.all([params, searchParams]);
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const data = await getTripDays(getDb(), actor, tripId);
  if (!data) notFound();
  const arrangements = data.access.canEdit ? await listTripArrangements(getDb(), actor, tripId) : null;
  const records = (await getTripRecords(getDb(), actor, tripId)) ?? [];
  const day = typeof query.day === "string" ? query.day : undefined;

  return (
    <>
      <TripHero trip={data.trip} segments={data.segments} active="days" />
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <DaysView
          data={data}
          initialDate={day}
          records={records}
          arrangements={arrangements && { list: arrangements.list, conflicts: arrangements.conflicts, pending: arrangements.pending }}
        />
      </div>
    </>
  );
}
