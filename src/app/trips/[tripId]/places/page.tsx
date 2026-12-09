import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getLodgingAdvice } from "@/ai/cards";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTripPage, getTripPlaceCards } from "@/trip/read";

import { segmentDates } from "../../format";
import { TripHero } from "../../trip-hero";
import { AiCardsButton, LodgingSection } from "./ai-places";
import { PlaceCards } from "./place-cards";

// 景點頁（T11）：這趟行程的景點卡，依區域瀏覽；可以手動編輯。

// 產生示意圖（T23）的 Server Action 單張約需半分鐘到一分鐘。
export const maxDuration = 120;

export default function PlacesPage({ params }: PageProps<"/trips/[tripId]/places">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: PageProps<"/trips/[tripId]/places">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const db = getDb();
  const page = await getTripPage(db, actor, tripId);
  const cards = await getTripPlaceCards(db, actor, tripId);
  if (!page || !cards) notFound();
  const advice = await getLodgingAdvice(db, actor, tripId);
  const dates = segmentDates(page.trip.startDate, page.segments.map((s) => s.nights));
  const missing = cards.places.filter((p) => !p.card).length;
  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="places" />
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-6 lg:px-8">
        <PlaceCards
          tripId={tripId}
          places={cards.places}
          canEdit={cards.access.canEdit}
          canIllustrate={cards.access.canIllustrate}
          aiButton={cards.access.canUseAi ? <AiCardsButton tripId={tripId} missing={missing} /> : null}
        />
        <LodgingSection
          tripId={tripId}
          segments={page.segments.map((s, i) => ({ id: s.id, city: s.city.name, checkIn: dates[i].checkIn, nights: s.nights }))}
          advice={Object.fromEntries(advice)}
          canUseAi={cards.access.canUseAi}
          canEdit={cards.access.canEdit}
        />
      </div>
    </>
  );
}
