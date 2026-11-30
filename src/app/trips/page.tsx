import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { listTripSummaries } from "@/trip/read";

import { shortDate } from "./format";
import { LoadSamplesButton } from "./load-samples-button";

export default function TripsPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">我的行程</h1>
        <Link href="/trips/new" className="rounded-lg bg-neutral-900 px-4 py-2 text-white dark:bg-white dark:text-neutral-900">
          建立行程
        </Link>
      </div>
      <Suspense fallback={<p className="text-neutral-500">讀取中…</p>}>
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
        <p className="text-neutral-600 dark:text-neutral-300">還沒有行程。按「建立行程」開始規劃。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {trips.map((trip) => (
            <li key={trip.id}>
              <Link
                href={`/trips/${trip.id}`}
                className="block rounded-xl border border-neutral-200 p-4 hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-semibold">{trip.title}</span>
                  <span className="shrink-0 text-xs text-neutral-500">{ROLE_LABELS[trip.role]}</span>
                </div>
                <div className="text-sm text-neutral-600 dark:text-neutral-300">
                  {shortDate(trip.startDate)} 出發・{trip.totalNights} 晚
                </div>
                <div className="text-sm text-neutral-500">{trip.cities.join(" → ")}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {actor.isAdmin && <LoadSamplesButton />}
    </>
  );
}
