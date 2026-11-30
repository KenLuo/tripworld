import { Suspense } from "react";

import { SignInButton } from "./sign-in-button";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-bold">登入 TripWorld</h1>
      <p className="text-neutral-600 dark:text-neutral-300">採邀請制，只有邀請名單內的 Google 帳號可以登入。</p>
      <Suspense>
        <LoginError searchParams={searchParams} />
      </Suspense>
      <SignInButton />
    </main>
  );
}

async function LoginError({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { error } = await searchParams;
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">
      登入失敗。這個 Google 帳號可能不在邀請名單內，請聯絡行程擁有者。
    </p>
  );
}
