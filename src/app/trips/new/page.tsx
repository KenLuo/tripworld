import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";

import { NewTripForm } from "./new-trip-form";

export default function NewTripPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">建立行程</h1>
        <Link href="/trips" className="text-sm underline">
          取消
        </Link>
      </div>
      <Suspense fallback={<p className="text-neutral-500">讀取中…</p>}>
        <RequireLogin />
      </Suspense>
    </main>
  );
}

async function RequireLogin() {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  return <NewTripForm />;
}
