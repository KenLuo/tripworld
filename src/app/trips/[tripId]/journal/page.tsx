import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTravelView } from "@/trip/travel-view";

import { JournalView } from "./journal-view";

// 旅途回顧（里程碑三 T29）：成員看整趟的計畫與實際、統計、短文與照片。

export default function JournalPage({ params }: PageProps<"/trips/[tripId]/journal">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-2xl px-4 py-10 text-muted">讀取中…</p>}>
        <JournalContent params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function JournalContent({ params }: { params: PageProps<"/trips/[tripId]/journal">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const data = await getTravelView(getDb(), actor, tripId);
  if (!data) notFound();
  return <JournalView data={data} backHref={`/trips/${tripId}/view`} />;
}
