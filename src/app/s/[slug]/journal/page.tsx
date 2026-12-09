import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { GUEST_COOKIE, guestActorFor, shareLinkAvailable } from "@/auth/share";
import { getDb } from "@/db/client";
import { getTravelView } from "@/trip/travel-view";

import { JournalView } from "../../../trips/[tripId]/journal/journal-view";

// 訪客的旅途回顧（里程碑三 T29）：短文與照片只有擁有者在分享設定開放才看得到（伺服器過濾）。

export default function ShareJournalPage({ params }: PageProps<"/s/[slug]/journal">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-2xl px-4 py-10 text-muted">讀取中…</p>}>
        <ShareJournalContent params={params} />
      </Suspense>
    </main>
  );
}

const SLUG = /^[A-Za-z0-9_-]{16,64}$/;

async function ShareJournalContent({ params }: { params: PageProps<"/s/[slug]/journal">["params"] }) {
  const [{ slug }, jar] = await Promise.all([params, cookies()]);
  const token = jar.get(GUEST_COOKIE)?.value;
  await connection();
  const db = getDb();
  if (!SLUG.test(slug) || !(await shareLinkAvailable(db, slug))) notFound();
  const actor = await guestActorFor(db, slug, token);
  // 還沒輸入密碼：回到分享頁輸入。
  if (!actor) redirect(`/s/${slug}`);
  const data = await getTravelView(db, actor, actor.tripId);
  if (!data || !data.recordsVisible) notFound();
  return <JournalView data={data} backHref={`/s/${slug}`} />;
}
