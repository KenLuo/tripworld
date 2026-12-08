import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { listTripSummaries } from "@/trip/read";

import { PlusIcon } from "../_ui/icons";
import { seasonClass, seasonName, seasonOf } from "../_ui/season";
import { shortDate } from "./format";
import { DeleteTripButton } from "./delete-trip-button";
import { LoadSamplesButton } from "./load-samples-button";

export default function TripsPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm tracking-[0.25em] text-muted">MY TRIPS</p>
          <h1 className="font-display text-3xl sm:text-4xl">我的行程</h1>
        </div>
        <Link href="/trips/new" className="btn-primary flex items-center gap-1.5">
          <PlusIcon size={16} />
          建立行程
        </Link>
      </div>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <TripList />
      </Suspense>
    </main>
  );
}

const ROLE_LABELS = { owner: "擁有者", editor: "同行編輯者", guest: "訪客" } as const;

async function TripList() {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  const trips = await listTripSummaries(getDb(), actor);
  return (
    <>
      {trips.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-line p-10 text-center text-muted">
          還沒有行程。按「建立行程」開始規劃下一趟旅行。
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {trips.map((trip) => {
            const season = seasonOf(trip.startDate, trip.timezone);
            return (
              <li key={trip.id} className="relative">
                <Link
                  href={trip.traveling ? `/trips/${trip.id}/view` : trip.hasDays ? `/trips/${trip.id}/days` : `/trips/${trip.id}`}
                  className={`${seasonClass(season)} group flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-card shadow-soft transition hover:-translate-y-0.5`}
                >
                  <div className="relative h-28 bg-[linear-gradient(135deg,var(--s-soft),var(--s-bg)_60%,var(--s-accent))]">
                    <span className="absolute top-4 left-4 rounded-full bg-card/80 px-3 py-1 text-xs text-season-deep backdrop-blur">
                      {seasonName(season)}・{trip.startDate.slice(0, 4)} 年 {Number(trip.startDate.slice(5, 7))} 月
                    </span>
                    <span className="absolute right-4 bottom-3 text-xs text-season-deep/80">{ROLE_LABELS[trip.role]}</span>
                  </div>
                  <div className="flex flex-1 flex-col gap-1.5 p-5">
                    <span className="font-display text-xl group-hover:text-season-deep">{trip.title}</span>
                    <span className="text-sm text-muted">
                      {shortDate(trip.startDate)} 出發・{trip.totalNights} 晚
                    </span>
                    <span className="mt-auto pt-2 text-sm text-ink/80">{trip.cities.join(" → ")}</span>
                  </div>
                </Link>
                {trip.canDelete && <DeleteTripButton tripId={trip.id} title={trip.title} />}
              </li>
            );
          })}
        </ul>
      )}
      {actor.isAdmin && <LoadSamplesButton />}
    </>
  );
}
