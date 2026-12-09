import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getUsageReport } from "@/usage/report";

import { QuotaRow } from "./quota-form";

// 用量管理頁（里程碑三 T30）：每人與每趟的用量、各項上限的調整。只有管理者。

export default function UsagePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl">用量管理</h1>
        <div className="flex gap-4 text-sm text-muted">
          <Link href="/admin/invites" className="underline underline-offset-4 hover:text-ink">
            邀請名單
          </Link>
          <Link href="/" className="underline underline-offset-4 hover:text-ink">
            回首頁
          </Link>
        </div>
      </div>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <UsageContent />
      </Suspense>
    </main>
  );
}

const usd = (value: number) => `US$${value.toFixed(2)}`;

async function UsageContent() {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  if (!actor.isAdmin) return <p data-testid="usage-forbidden">只有管理者可以查看用量。</p>;
  await connection();
  const report = await getUsageReport(getDb(), actor);
  return (
    <>
      <p className="text-sm text-muted">
        本月 AI 費用合計{" "}
        <span className="font-medium text-ink" data-testid="usage-month-cost">
          {usd(report.totals.costMonthUsd)}
        </span>
        ・今天 AI 次數合計 {report.totals.aiToday}。「今天」「本月」以台灣時間計；天氣依各趟行程的時區。費用依價目表估算，以各服務的帳單為準。
      </p>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">上限</h2>
        <p className="text-sm text-muted">調整後下一次檢查就生效。達上限時功能暫停並向使用者說明原因。</p>
        <ul className="divide-y divide-line" data-testid="quota-list">
          {report.quotas.map((quota) => (
            <QuotaRow key={quota.scope} quota={quota} />
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">每人</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="usage-users">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">使用者</th>
                <th className="py-1 pr-3 text-right font-normal">今天 AI</th>
                <th className="py-1 pr-3 text-right font-normal">本月 AI</th>
                <th className="py-1 text-right font-normal">本月費用</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.users.map((user) => (
                <tr key={user.id}>
                  <td className="py-1.5 pr-3">
                    {user.name}
                    <span className="ml-2 text-xs break-all text-muted">{user.email}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{user.aiToday}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{user.aiMonth}</td>
                  <td className="py-1.5 text-right tabular-nums">{usd(user.costMonthUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">每趟行程（累計）</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="usage-trips">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">行程</th>
                <th className="py-1 pr-3 text-right font-normal">AI 次數</th>
                <th className="py-1 pr-3 text-right font-normal">AI 費用</th>
                <th className="py-1 pr-3 text-right font-normal">網路搜尋</th>
                <th className="py-1 pr-3 text-right font-normal">地點查詢</th>
                <th className="py-1 pr-3 text-right font-normal">今天天氣</th>
                <th className="py-1 pr-3 text-right font-normal">示意圖</th>
                <th className="py-1 text-right font-normal">照片</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.trips.map((trip) => (
                <tr key={trip.id} data-testid="usage-trip">
                  <td className="py-1.5 pr-3">
                    {trip.title}
                    <span className="ml-2 text-xs text-muted">
                      {trip.startDate}・{trip.ownerName ?? "沒有擁有者"}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{trip.aiCalls}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{usd(trip.aiCostUsd)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{trip.searches}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{trip.places}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{trip.weatherToday}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{trip.images}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {trip.photos} 張・{trip.photoMb} MB
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
