import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { airportFromHeaders } from "@/places/airports";
import { listWishes } from "@/wishes/wishes";

import { draftDates, listOpenDrafts } from "@/ai/draft";

import { shortDate } from "../format";
import { NewTripTabs } from "./new-trip-tabs";

export default function NewTripPage({ searchParams }: PageProps<"/trips/new">) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm tracking-[0.25em] text-muted">NEW TRIP</p>
          <h1 className="font-display text-3xl sm:text-4xl">建立行程</h1>
          <p className="mt-2 text-muted">先請 AI 擬一份草案，或自己決定去哪些城市、各住幾晚。每天要做什麼，之後再慢慢排。</p>
        </div>
        <Link href="/trips" className="text-sm text-muted underline underline-offset-4 hover:text-ink">
          取消
        </Link>
      </div>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <RequireLogin searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function RequireLogin({ searchParams }: { searchParams: PageProps<"/trips/new">["searchParams"] }) {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  const { wishes } = await searchParams;
  const ids = typeof wishes === "string" ? wishes.split(",").filter(Boolean) : [];
  // 只帶入自己的條目。
  const chosen = ids.length
    ? (await listWishes(getDb(), actor))
        .filter((w) => ids.includes(w.id))
        .map((w) => ({ id: w.id, title: w.place?.name ?? w.rawInput }))
    : [];
  const drafts = await listOpenDrafts(getDb(), actor);
  const defaultAirport = airportFromHeaders(await headers());
  return (
    <div className="flex flex-col gap-8">
      {drafts.length > 0 && (
        <section
          aria-label="還沒完成的草案"
          className="flex flex-col gap-4 rounded-3xl border-2 border-brand/60 bg-brand/10 p-5 shadow-soft sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl sm:text-2xl">還沒完成的草案（{drafts.length}）</h2>
            <p className="text-sm text-muted">接著改，或用草案建立行程</p>
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {drafts.map((d) => {
              if (d.preparing) {
                return (
                  <li key={d.id}>
                    <Link
                      href={`/trips/drafts/${d.id}`}
                      className="flex h-full flex-col gap-1.5 rounded-2xl border border-line bg-card p-4 transition hover:-translate-y-0.5 hover:border-brand hover:shadow-soft"
                    >
                      <span className="font-display text-lg">{d.destination}</span>
                      <span className="text-sm text-muted">準備中：還沒請 AI 擬草案</span>
                      <span className="mt-auto pt-2 text-sm font-medium text-brand">繼續準備 →</span>
                    </Link>
                  </li>
                );
              }
              const dates = draftDates(d.period);
              return (
                <li key={d.id}>
                  <Link
                    href={`/trips/drafts/${d.id}`}
                    className="flex h-full flex-col gap-1.5 rounded-2xl border border-line bg-card p-4 transition hover:-translate-y-0.5 hover:border-brand hover:shadow-soft"
                  >
                    <span className="font-display text-lg">{d.title || "未命名的草案"}</span>
                    <span className="text-sm text-muted">
                      {shortDate(dates.departDate)} 出發・{shortDate(dates.homeDate)} 回到家・在當地 {d.period.nights} 晚
                    </span>
                    <span className="truncate text-sm">{d.cities.join(" → ")}</span>
                    <span className="mt-auto pt-2 text-sm font-medium text-brand">繼續編輯 →</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <NewTripTabs wishes={chosen} defaultTab={chosen.length ? "manual" : "ai"} defaultAirport={defaultAirport} />
    </div>
  );
}
