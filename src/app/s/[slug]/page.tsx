import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { GUEST_COOKIE, guestActorFor, shareLinkAvailable } from "@/auth/share";
import { getDb } from "@/db/client";
import { getTravelView } from "@/trip/travel-view";

import { TravelView } from "../../trips/[tripId]/view/travel-view";
import { UnlockForm } from "./unlock-form";

// 分享連結（T19）：訪客憑密碼唯讀「帶出門看」的頁面。內容依權限模組過濾，敏感欄位只有擁有者開放的才看得到。

export default function SharePage({ params, searchParams }: PageProps<"/s/[slug]">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-2xl px-4 py-10 text-muted">讀取中…</p>}>
        <ShareContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const SLUG = /^[A-Za-z0-9_-]{16,64}$/;

async function ShareContent({
  params,
  searchParams,
}: {
  params: PageProps<"/s/[slug]">["params"];
  searchParams: PageProps<"/s/[slug]">["searchParams"];
}) {
  // 先讀 Cookie，讓這段在請求時才執行（之後才查資料庫、取現在時間）。
  const [{ slug }, query, jar] = await Promise.all([params, searchParams, cookies()]);
  const token = jar.get(GUEST_COOKIE)?.value;
  // 這一頁一律在請求時繪製（查資料庫、驗證憑證），不預先繪製。
  await connection();
  const db = getDb();
  if (!SLUG.test(slug) || !(await shareLinkAvailable(db, slug))) {
    return <Message title="看不到這趟行程" text="這個分享連結不存在或已停用。請向分享給你的人確認。" />;
  }
  const actor = await guestActorFor(db, slug, token);
  if (!actor) {
    return (
      <div className="mx-auto flex w-full max-w-sm flex-col gap-4 px-4 py-16">
        <h1 className="font-display text-2xl">有人分享了一趟行程給你</h1>
        <p className="text-muted">請輸入分享給你的人提供的密碼。</p>
        <UnlockForm slug={slug} />
      </div>
    );
  }
  const data = await getTravelView(db, actor, actor.tripId);
  if (!data) return <Message title="看不到這趟行程" text="這個分享連結不存在或已停用。請向分享給你的人確認。" />;
  return <TravelView data={data} initialDate={typeof query.day === "string" ? query.day : undefined} journalHref={`/s/${slug}/journal`} />;
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-3 px-4 py-16" data-testid="share-unavailable">
      <h1 className="font-display text-2xl">{title}</h1>
      <p className="text-muted">{text}</p>
    </div>
  );
}
