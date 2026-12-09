import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { listInvites } from "@/auth/invites";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";

import { removeInviteAction } from "./actions";
import { AddInviteForm } from "./add-invite-form";

export default function InvitesPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl">邀請名單</h1>
        <div className="flex gap-4 text-sm text-muted">
          <Link href="/admin/usage" className="underline underline-offset-4 hover:text-ink">
            用量管理
          </Link>
          <Link href="/admin/illustrations" className="underline underline-offset-4 hover:text-ink">
            示意圖試產
          </Link>
          <Link href="/" className="underline underline-offset-4 hover:text-ink">
            回首頁
          </Link>
        </div>
      </div>
      <p className="text-sm text-muted">
        只有名單內的 Google 帳號可以登入。移出名單後，對方已建立的帳號會保留，但無法再登入。
      </p>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <InviteList />
      </Suspense>
    </main>
  );
}

async function InviteList() {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  if (!actor.isAdmin) return <p>只有管理者可以管理邀請名單。</p>;
  const rows = await listInvites(getDb(), actor);
  return (
    <>
      <AddInviteForm />
      {rows.length === 0 ? (
        <p className="text-muted">名單目前是空的。</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((invite) => (
            <li key={invite.email} className="flex items-center justify-between gap-2 py-2">
              <span className="break-all">{invite.email}</span>
              <form action={removeInviteAction}>
                <input type="hidden" name="email" value={invite.email} />
                <button type="submit" className="text-sm text-danger underline">
                  移出
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
