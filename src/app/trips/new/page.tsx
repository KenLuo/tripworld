import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { listWishes } from "@/wishes/wishes";

import { listOpenDrafts } from "@/ai/draft";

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
  return (
    <div className="flex flex-col gap-8">
      {drafts.length > 0 && (
        <section aria-label="還沒完成的草案" className="flex flex-col gap-2">
          <p className="text-sm text-muted">還沒完成的草案</p>
          <ul className="flex flex-wrap gap-2">
            {drafts.map((d) => (
              <li key={d.id}>
                <Link href={`/trips/drafts/${d.id}`} className="block rounded-2xl border border-line bg-card px-4 py-2 text-sm hover:border-brand">
                  <span className="font-medium">{d.title || "未命名的草案"}</span>
                  <span className="ml-2 text-muted">
                    {shortDate(d.period.startDate)} 起 {d.period.nights} 晚・{d.cities.join("、")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <NewTripTabs wishes={chosen} defaultTab={chosen.length ? "manual" : "ai"} />
    </div>
  );
}
