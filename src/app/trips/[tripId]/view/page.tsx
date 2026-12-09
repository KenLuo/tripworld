import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTravelView } from "@/trip/travel-view";

import { TravelView } from "./travel-view";

// 手機閱覽頁（T17）：帶出門看的唯讀頁面。成員與訪客共用，內容依權限過濾。

export default function ViewPage({ params, searchParams }: PageProps<"/trips/[tripId]/view">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-2xl px-4 py-10 text-muted">讀取中…</p>}>
        <ViewContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ViewContent({
  params,
  searchParams,
}: {
  params: PageProps<"/trips/[tripId]/view">["params"];
  searchParams: PageProps<"/trips/[tripId]/view">["searchParams"];
}) {
  const [{ tripId }, query] = await Promise.all([params, searchParams]);
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const data = await getTravelView(getDb(), actor, tripId);
  if (!data) notFound();
  return <TravelView data={data} initialDate={typeof query.day === "string" ? query.day : undefined} journalHref={`/trips/${tripId}/journal`} />;
}
