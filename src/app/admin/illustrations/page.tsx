import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { illustrationSetup } from "@/illustrations/config";
import { DEFAULT_MODELS, IMAGE_PROVIDERS, imageProviderFromEnv, PROVIDER_LABELS } from "@/illustrations/provider";
import { illustrationsFor, tripImagesUsage } from "@/illustrations/service";
import { getTripPlaceCards, listTripSummaries } from "@/trip/read";

import { IllustrateButton } from "../../trips/[tripId]/places/illustrations";

// 示意圖試產比較（T23，只有管理者）：同一組提示詞，兩家服務各畫同一批景點，並排比較後決定採用哪一家。
// 採用的服務以環境變數 ILLUSTRATION_PROVIDER 設定（openai 或 gemini）。

export const maxDuration = 120;

export default function IllustrationTrialPage({ searchParams }: PageProps<"/admin/illustrations">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-3xl">示意圖試產比較</h1>
        <Link href="/admin/invites" className="text-sm text-muted underline underline-offset-4 hover:text-ink">
          邀請名單
        </Link>
      </div>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ searchParams }: { searchParams: PageProps<"/admin/illustrations">["searchParams"] }) {
  const { trip: tripParam } = await searchParams;
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  if (!actor.isAdmin) return <p>只有管理者可以試產示意圖。</p>;

  const db = getDb();
  const setup = illustrationSetup();
  const trips = (await listTripSummaries(db, actor)).filter((t) => t.role !== "guest");
  const tripId = typeof tripParam === "string" && UUID.test(tripParam) ? tripParam : null;
  const cards = tripId ? await getTripPlaceCards(db, actor, tripId) : null;

  return (
    <>
      <section className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-5 text-sm">
        <p>
          儲存（R2）：{setup.storage ? "已設定" : "未設定（需要 R2_ACCOUNT_ID、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY、R2_BUCKET）"}
        </p>
        {IMAGE_PROVIDERS.map((id) => {
          const provider = imageProviderFromEnv(id);
          return (
            <p key={id}>
              {PROVIDER_LABELS[id]}：{provider ? `模型 ${provider.model}` : `未設定金鑰（預設模型 ${DEFAULT_MODELS[id]}）`}
              {setup.active === id && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-xs text-paper">採用中</span>}
            </p>
          );
        })}
        <p className="text-muted">
          兩家用同一組提示詞（B 線稿淡彩）。比較線條穩定度與景點之間的一致性後，在 Vercel 設定 <code>ILLUSTRATION_PROVIDER</code>（openai 或 gemini）並重新部署；未設定時採用第一個有金鑰的服務（OpenAI 優先）。試產的張數計入該行程的上限。
        </p>
      </section>

      <nav className="flex flex-wrap gap-1.5" aria-label="選擇行程">
        {trips.map((t) => (
          <Link
            key={t.id}
            href={`/admin/illustrations?trip=${t.id}`}
            className={`rounded-full px-3 py-1 text-sm ${t.id === tripId ? "bg-ink text-paper" : "border border-line bg-card text-muted"}`}
          >
            {t.title}
          </Link>
        ))}
      </nav>

      {tripId && !cards && <p>找不到這趟行程。</p>}
      {tripId && cards && <Comparison tripId={tripId} places={cards.places} canGenerate={!!setup.storage} />}
    </>
  );
}

async function Comparison({
  tripId,
  places,
  canGenerate,
}: {
  tripId: string;
  places: { placeId: string; name: string; city: string | null }[];
  canGenerate: boolean;
}) {
  const db = getDb();
  const setup = illustrationSetup();
  const drawings = await illustrationsFor(db, places.map((p) => p.placeId), setup.storage, setup.active);
  const usage = await tripImagesUsage(db, tripId);
  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        這趟已生成 {usage.used} 張，上限 {usage.limit} 張。
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-separate border-spacing-2 text-sm">
          <thead>
            <tr className="text-left text-muted">
              <th className="w-40 font-normal">地點</th>
              {IMAGE_PROVIDERS.map((id) => (
                <th key={id} className="font-normal">
                  {PROVIDER_LABELS[id]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {places.map((place) => (
              <tr key={place.placeId} className="align-top" data-testid="trial-row">
                <td>
                  <p className="font-medium">{place.name}</p>
                  {place.city && <p className="text-xs text-muted">{place.city}</p>}
                </td>
                {IMAGE_PROVIDERS.map((id) => {
                  const image = drawings.get(place.placeId)?.all[id];
                  return (
                    <td key={id}>
                      {image ? (
                        <a href={image.url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={image.thumbUrl} alt={`${place.name}（${PROVIDER_LABELS[id]}）`} className="aspect-[3/2] w-full rounded-xl bg-paper object-cover" />
                        </a>
                      ) : canGenerate && imageProviderFromEnv(id) ? (
                        <IllustrateButton tripId={tripId} placeId={place.placeId} compare={id} label={`用 ${PROVIDER_LABELS[id]} 畫`} />
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
