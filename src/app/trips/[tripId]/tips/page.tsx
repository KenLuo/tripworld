import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTripPage, getTripTips } from "@/trip/read";

import { TripHero } from "../../trip-hero";
import { TipSections } from "./tip-sections";

// 行程資訊頁（T21）：交通建議、主題資訊、小提醒。閱覽頁也看得到。

export default function TipsPage({ params }: PageProps<"/trips/[tripId]/tips">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-4xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: PageProps<"/trips/[tripId]/tips">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const db = getDb();
  const page = await getTripPage(db, actor, tripId);
  const tips = await getTripTips(db, actor, tripId);
  if (!page || !tips) notFound();
  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="tips" />
      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <TipSections tripId={tripId} sections={tips.sections} canEdit={tips.canEdit} />
      </div>
    </>
  );
}
