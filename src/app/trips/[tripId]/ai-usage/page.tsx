import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { FEATURE_LABELS, tripAiUsage } from "@/ai/usage";
import { formatTokens, formatUsd, totalTokens } from "@/ai/pricing";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTripPage } from "@/trip/read";

import { TripHero } from "../../trip-hero";

// 這趟行程的 AI 用量總表：合計、依功能、每一次呼叫。含建立行程前的草案階段。
// 費用是依公開價格估算的美元金額，實際以 Anthropic 帳單為準。只有擁有者（可使用 AI 的人）看得到。

export default function AiUsagePage({ params }: PageProps<"/trips/[tripId]/ai-usage">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const time = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

async function Content({ params }: { params: PageProps<"/trips/[tripId]/ai-usage">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const db = getDb();
  const page = await getTripPage(db, actor, tripId);
  if (!page) notFound();

  if (!page.access.canUseAi) {
    return (
      <>
        <TripHero trip={page.trip} segments={page.segments} active="usage" />
        <p className="mx-auto w-full max-w-4xl px-4 py-8 text-muted sm:px-6 lg:px-8">AI 用量與費用只有行程擁有者看得到。</p>
      </>
    );
  }

  const usage = await tripAiUsage(db, tripId);
  const t = usage.total;
  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="usage" />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="AI 用量合計" data-testid="usage-total">
          {[
            ["呼叫次數", `${t.calls} 次`],
            ["總 token", formatTokens(totalTokens(t))],
            ["輸入／輸出", `${formatTokens(t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens)}／${formatTokens(t.outputTokens)}`],
            ["預估費用", formatUsd(t.costUsd)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-3xl border border-line bg-card p-4 shadow-soft">
              <p className="text-xs text-muted">{label}</p>
              <p className="mt-1 font-display text-xl tabular-nums sm:text-2xl">{value}</p>
            </div>
          ))}
        </section>
        <p className="text-xs text-muted">
          費用依 Claude API 公開價格估算（美元，網路搜尋每次 $0.01），含建立行程前草案階段的用量；實際金額以 Anthropic 帳單為準。輸入含快取讀寫。
        </p>

        <section className="rounded-3xl border border-line bg-card p-5" aria-label="依功能">
          <h2 className="mb-3 font-semibold">依功能</h2>
          {usage.byFeature.length === 0 ? (
            <p className="text-sm text-muted">這趟行程還沒有用過 AI。</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="pb-2 font-normal">功能</th>
                  <th className="pb-2 text-right font-normal">次數</th>
                  <th className="pb-2 text-right font-normal">token</th>
                  <th className="pb-2 text-right font-normal">預估費用</th>
                </tr>
              </thead>
              <tbody>
                {usage.byFeature.map((row) => (
                  <tr key={row.feature} className="border-t border-line">
                    <td className="py-2">{FEATURE_LABELS[row.feature]}</td>
                    <td className="py-2 text-right tabular-nums">{row.calls}</td>
                    <td className="py-2 text-right tabular-nums">{formatTokens(totalTokens(row))}</td>
                    <td className="py-2 text-right tabular-nums">{formatUsd(row.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {usage.recent.length > 0 && (
          <section className="rounded-3xl border border-line bg-card p-5" aria-label="每一次呼叫">
            <h2 className="mb-3 font-semibold">每一次呼叫（最近 50 次）</h2>
            <ul className="flex flex-col divide-y divide-line text-sm">
              {usage.recent.map((call) => (
                <li key={call.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
                  <span>
                    {FEATURE_LABELS[call.feature]}
                    <span className="ml-2 text-xs text-muted">
                      {time.format(call.at)}・{call.model}
                    </span>
                  </span>
                  <span className="tabular-nums text-muted">
                    輸入 {formatTokens(call.inputTokens + call.cacheReadTokens + call.cacheWriteTokens)}・輸出 {formatTokens(call.outputTokens)}・
                    {call.webSearches > 0 && `搜尋 ${call.webSearches} 次・`}
                    <span className="text-ink">{formatUsd(call.costUsd)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
