import { Suspense } from "react";

import { loginErrorMessage } from "./error-message";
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
  const code = Array.isArray(error) ? error[0] : error;
  if (!code) return null;
  return (
    <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-danger">
      {loginErrorMessage(code)}
      <span className="mt-1 block text-xs opacity-70">錯誤代碼：{code}</span>
    </p>
  );
}
