import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { listWishes } from "@/wishes/wishes";

import { WishList } from "./wish-list";

export default function WishesPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <p className="text-sm tracking-[0.25em] text-muted">WISH LIST</p>
        <h1 className="font-display text-3xl sm:text-4xl">願望清單</h1>
        <p className="mt-2 max-w-2xl text-muted">
          看到想去的地方就先記下來，一句話或貼上 Google 地圖連結都可以。規劃新旅程時，勾選幾個條目就能開始。
        </p>
      </div>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  const wishes = await listWishes(getDb(), actor);
  return (
    <WishList
      wishes={wishes.map((w) => ({ ...w, createdAt: w.createdAt.toISOString() }))}
    />
  );
}
