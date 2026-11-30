import { Suspense } from "react";

import { SignInButton } from "./sign-in-button";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-3xl border border-line bg-card p-8 shadow-soft">
      <h1 className="font-display text-3xl">登入 TripWorld</h1>
      <p className="text-muted">採邀請制，只有邀請名單內的 Google 帳號可以登入。</p>
      <Suspense>
        <LoginError searchParams={searchParams} />
      </Suspense>
      <SignInButton />
      </div>
    </main>
  );
}

async function LoginError({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { error } = await searchParams;
  if (!error) return null;
  return (
    <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-danger">
      登入失敗。這個 Google 帳號可能不在邀請名單內，請聯絡行程擁有者。
    </p>
  );
}
