import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getCurrentUser } from "@/auth/session";

import { SeasonLogo } from "./_ui/logo";

export default function Home() {
  return (
    <main className="relative flex flex-1 items-center overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_30rem_at_10%_0%,#f4dcc0_0%,transparent_60%),radial-gradient(50rem_30rem_at_100%_100%,#d3ecec_0%,transparent_60%)] opacity-70 dark:opacity-20"
      />
      <div className="relative mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-16 sm:px-6 lg:px-8">
        <SeasonLogo className="h-16 w-16 drop-shadow-sm" />
        <p className="text-sm tracking-[0.3em] text-muted">SLOW TRAVEL PLANNER</p>
        <h1 className="max-w-2xl font-display text-4xl leading-tight sm:text-5xl">
          把旅程慢慢排好，
          <br />
          出發時只管好好玩。
        </h1>
        <p className="max-w-xl text-lg text-muted">
          先決定城市與天數，再安排每一天。規劃、旅途中查看、回來後記錄，都在同一份行程上。
        </p>
        <Suspense fallback={null}>
          <Entry />
        </Suspense>
      </div>
    </main>
  );
}

async function Entry() {
  const user = await getCurrentUser();
  if (user) redirect("/trips");
  return (
    <div>
      <Link href="/login" className="btn-primary inline-block">
        登入開始規劃
      </Link>
    </div>
  );
}
