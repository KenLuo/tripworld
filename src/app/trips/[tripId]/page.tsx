import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTripPage } from "@/trip/read";

import { Members } from "./members";
import { SegmentEditor } from "./segment-editor";

export default function TripPage({ params }: PageProps<"/trips/[tripId]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-8">
      <Link href="/trips" className="text-sm underline">
        ← 我的行程
      </Link>
      <Suspense fallback={<p className="text-neutral-500">讀取中…</p>}>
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
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">{page.trip.title}</h1>
        {page.trip.subtitle && <p className="text-neutral-500">{page.trip.subtitle}</p>}
        {page.trip.theme && <p className="text-sm text-neutral-600 dark:text-neutral-300">{page.trip.theme}</p>}
      </header>
      <SegmentEditor
        tripId={page.trip.id}
        startDate={page.trip.startDate}
        canEdit={page.access.canEdit}
        segments={page.segments}
      />
      {page.unscheduledCount > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          有 {page.unscheduledCount} 個項目因晚數調整回到「未排入」，可在每日畫面重新安排。
        </p>
      )}
      {page.access.canManageMembers && <Members tripId={page.trip.id} members={page.members} />}
    </>
  );
}
