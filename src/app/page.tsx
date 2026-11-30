import Link from "next/link";
import { Suspense } from "react";

import { getCurrentUser } from "@/auth/session";

import { SignOutButton } from "./sign-out-button";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-bold">TripWorld</h1>
      <p className="text-base text-neutral-600 dark:text-neutral-300">旅程規劃與記錄。功能開發中。</p>
      <Suspense fallback={<p className="text-neutral-500">讀取登入狀態…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

async function Account() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href="/login" className="underline">
        登入
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span>已登入：{user.name}</span>
      <Link href="/trips" className="text-sm underline">
        我的行程
      </Link>
      {user.isAdmin && (
        <Link href="/admin/invites" className="text-sm underline">
          邀請名單
        </Link>
      )}
      <SignOutButton />
    </div>
  );
}
