import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { canOnTrip } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { getPreflight } from "@/trip/preflight";
import { getTripPage } from "@/trip/read";

import { shortDate } from "../../format";
import { TripHero } from "../../trip-hero";
import { type ChecklistItem, ManualChecklist, RefreshGeoButton } from "./preflight-ui";

// 出發前檢查（里程碑三 T31）：只有擁有者看得到。座標更新、備份下載、各服務的設定與使用紀錄、
// 人工確認清單。完成後把結果記入 HANDOFF.md。

export default function PreflightPage({ params }: PageProps<"/trips/[tripId]/preflight">) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-4xl px-4 py-10 text-muted sm:px-6 lg:px-8">讀取中…</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CHECKLIST: ChecklistItem[] = [
  { id: "services", label: "上面每一項服務都在正式網站試過一次", detail: "依各項的「怎麼試」操作；示意圖可略過" },
  { id: "geo", label: "座標已更新，顯示「全部撐得到回家那天」", detail: "出發前一週內做" },
  { id: "backup", label: "下載備份並存到雲端硬碟或電腦（不只存在手機）", detail: "出發前一天再下載一次最新的" },
  { id: "home-screen", label: "每位家人的手機都已把網站加入主畫面並登入", detail: "iPhone：Safari 分享 → 加入主畫面；Android：Chrome 選單 → 安裝應用程式" },
  { id: "offline", label: "每位家人的手機都在飛航模式下打開過閱覽頁一次", detail: "先連網打開一次閱覽頁與每一天，再開飛航模式重開，看得到行程即可" },
  { id: "offline-record", label: "飛航模式下打卡一次，恢復連線後自動送出", detail: "確認後可在閱覽頁刪除這筆測試記錄" },
  { id: "budget", label: "各服務後台已設每月預算警示", detail: "Anthropic Console、Google Cloud（Places）、OpenAI 或 Google AI Studio（示意圖）、Cloudflare R2" },
  { id: "share", label: "要給親友看的分享連結已建立，並用無痕視窗試過密碼", detail: "確認短文、照片是否要開放" },
];

async function Content({ params }: { params: PageProps<"/trips/[tripId]/preflight">["params"] }) {
  const { tripId } = await params;
  const actor = await getActor();
  if (actor.kind === "anonymous") redirect("/login");
  if (!UUID.test(tripId)) notFound();
  const db = getDb();
  if (!(await canOnTrip(db, actor, tripId, "trip.export"))) notFound();
  const page = await getTripPage(db, actor, tripId);
  const preflight = await getPreflight(db, tripId);
  if (!page || !preflight) notFound();
  const { geo, services, dates } = preflight;
  const day = (date: Date) => date.toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric" });
  const time = (date: Date) =>
    date.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

  return (
    <>
      <TripHero trip={page.trip} segments={page.segments} active="preflight" />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-1">
          <h2 className="font-display text-2xl">出發前檢查</h2>
          <p className="text-muted">
            {shortDate(dates.departDate)} 出發、{shortDate(dates.homeDate)} 回到家。建議出發前一週內逐項做完，結果記入交接文件。
          </p>
        </header>

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5" aria-labelledby="geo-title">
          <h3 id="geo-title" className="text-lg font-medium">
            地點座標
          </h3>
          <p className="text-sm text-muted">
            依地圖服務條款，座標只能保存 30 天，AI 排行程時用它判斷遠近。要撐到回家那天，最早 {day(geo.earliest)} 更新。每個地點算一次地點查詢。
          </p>
          <p data-testid="geo-status">
            {geo.verified === 0
              ? "這趟行程沒有經地圖服務驗證的地點。"
              : geo.stale === 0
                ? `${geo.verified} 個地點的座標全部撐得到回家那天。`
                : `${geo.verified} 個地點中，${geo.stale} 個要重新取得座標。`}
            {geo.unverified > 0 && `（另有 ${geo.unverified} 個未驗證的地點，沒有座標。）`}
          </p>
          {geo.tooEarly && geo.stale > 0 && <p className="text-sm text-danger">現在更新太早，座標會在回家前被清除；請 {day(geo.earliest)} 之後再按。</p>}
          <RefreshGeoButton tripId={tripId} disabled={geo.stale === 0 || geo.tooEarly} />
        </section>

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5" aria-labelledby="backup-title">
          <h3 id="backup-title" className="text-lg font-medium">
            行程備份
          </h3>
          <p className="text-sm text-muted">
            整趟行程存成一個 JSON 檔：每天的項目、訂位（含訂位代號）、景點卡、行程資訊、旅途記錄與照片清單。照片檔本身、地點座標、分享連結不在內。
            檔案含訂位代號與成員信箱，請存在自己的雲端硬碟或電腦，不要公開分享。服務中斷時可由管理者匯回。
          </p>
          <a href={`/api/trips/${tripId}/export`} download className="btn-primary self-start">
            下載備份
          </a>
        </section>

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5" aria-labelledby="services-title">
          <h3 id="services-title" className="text-lg font-medium">
            各服務
          </h3>
          <p className="text-sm text-muted">這裡只看設定與這趟行程的使用紀錄，不會呼叫外部服務。每一項請在正式網站照「怎麼試」做一次。</p>
          <ul className="flex flex-col divide-y divide-line" aria-label="服務檢查">
            {services.map((s) => (
              <li key={s.key} className="flex flex-col gap-0.5 py-3" data-testid={`service-${s.key}`}>
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{s.label}</span>
                  <span className={s.configured ? "text-sm text-ok" : "text-sm text-danger"}>{s.configured ? "已設定" : "未設定"}</span>
                  {s.lastUsed && <span className="text-sm text-muted">這趟最近一次使用：{time(s.lastUsed)}</span>}
                </span>
                {s.note && <span className="text-sm text-muted">{s.note}</span>}
                <span className="text-sm text-muted">怎麼試：{s.howToTry}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5" aria-labelledby="manual-title">
          <h3 id="manual-title" className="text-lg font-medium">
            人工確認
          </h3>
          <p className="text-sm text-muted">打勾只記在這個瀏覽器裡。</p>
          <ManualChecklist tripId={tripId} items={CHECKLIST} />
        </section>
      </div>
    </>
  );
}
