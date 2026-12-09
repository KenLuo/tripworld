import { connection } from "next/server";
import { Suspense } from "react";

import { findUsableInviteLink } from "@/auth/invite-links";
import { getDb } from "@/db/client";

import { JoinButton } from "./join-button";

// 一次性邀請連結：家人點開後以 Google 登入，信箱自動加入邀請名單；有指定行程的同時成為同行編輯者。

export default function JoinPage({ params, searchParams }: PageProps<"/join/[token]">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-3xl border border-line bg-card p-8 shadow-soft">
        <Suspense fallback={<p className="text-muted">讀取中…</p>}>
          <JoinContent params={params} searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function JoinContent({
  params,
  searchParams,
}: {
  params: PageProps<"/join/[token]">["params"];
  searchParams: PageProps<"/join/[token]">["searchParams"];
}) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  // 一律在請求時查詢連結狀態，不預先繪製。
  await connection();
  const link = await findUsableInviteLink(getDb(), token);
  if (!link) {
    return (
      <div className="flex flex-col gap-3" data-testid="join-unavailable">
        <h1 className="font-display text-2xl">邀請連結已失效</h1>
        <p className="text-muted">這個連結已經用過、已過期或被撤銷。請向邀請你的人要一個新的連結。</p>
      </div>
    );
  }
  return (
    <>
      <h1 className="font-display text-3xl">歡迎加入 TripWorld</h1>
      <p className="text-muted">
        {link.tripTitle ? `邀請你一起規劃「${link.tripTitle}」。` : "有人邀請你使用 TripWorld。"}
        用 Google 帳號登入就完成了，之後用同一個帳號登入即可。
      </p>
      {query.error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-danger">
          登入沒有完成，請再試一次。
        </p>
      )}
      <JoinButton token={token} callbackURL={link.tripId ? `/trips/${link.tripId}` : "/"} />
      <p className="text-xs text-muted">這個連結只能使用一次，請不要轉傳給其他人。</p>
    </>
  );
}
