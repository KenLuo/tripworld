import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { INVITE_LINK_DAYS, listInviteLinks } from "@/auth/invite-links";
import { listInvites } from "@/auth/invites";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { listTripSummaries } from "@/trip/read";

import { removeInviteAction, revokeInviteLinkAction } from "./actions";
import { AddInviteForm } from "./add-invite-form";
import { InviteLinkForm } from "./invite-link-form";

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
  const db = getDb();
  const [rows, links, trips] = await Promise.all([
    listInvites(db, actor),
    listInviteLinks(db, actor),
    listTripSummaries(db, actor),
  ]);
  const ownTrips = trips.filter((trip) => trip.role === "owner").map(({ id, title }) => ({ id, title }));
  return (
    <>
      <InviteLinkForm trips={ownTrips} days={INVITE_LINK_DAYS} />
      {links.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">最近產生的連結</h2>
          <ul className="divide-y divide-line" data-testid="invite-links">
            {links.map((link) => (
              <li key={link.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">
                    {link.label ?? "（未填備註）"}
                    {link.tripTitle && <span className="text-muted">・{link.tripTitle}</span>}
                  </span>
                  <span className="block text-xs text-muted">
                    {link.usedAt
                      ? `已使用：${link.usedEmail ?? ""}（${formatTaipei(link.usedAt)}）`
                      : link.expired
                        ? `已過期（${formatTaipei(link.expiresAt)}）`
                        : `尚未使用，${formatTaipei(link.expiresAt)} 失效`}
                  </span>
                </span>
                {!link.usedAt && !link.expired && (
                  <form action={revokeInviteLinkAction}>
                    <input type="hidden" name="id" value={link.id} />
                    <button type="submit" className="shrink-0 text-danger underline">
                      撤銷
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2 className="font-semibold">邀請名單</h2>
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

// 管理者多半在台灣，時間一律用台灣時間顯示。
function formatTaipei(date: Date) {
  return date.toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
