import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { type DraftInput, getDraft } from "@/ai/draft";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { airportLabel } from "@/places/airports";

import { ArrangementsPanel } from "../../../_ui/arrangements-panel";
import { shortDate } from "../../format";
import { DraftEditor } from "./draft-editor";
import { GenerateButton } from "./generate-button";
import { InterviewPanel } from "./interview-panel";

export default function DraftPage({ params }: PageProps<"/trips/drafts/[draftId]">) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm tracking-[0.25em] text-muted">TRIP DRAFT</p>
          <h1 className="font-display text-3xl sm:text-4xl">行程草案</h1>
          <p className="mt-2 text-muted">勾選想去的地方、調整城市與晚數，或直接跟 AI 說要怎麼改。滿意了再建立行程。</p>
        </div>
        <Link href="/trips/new" className="text-sm text-muted underline underline-offset-4 hover:text-ink">
          回到建立行程
        </Link>
      </div>
      <Suspense fallback={<p className="text-muted">讀取中…</p>}>
        <Draft params={params} />
      </Suspense>
    </main>
  );
}

async function Draft({ params }: { params: PageProps<"/trips/drafts/[draftId]">["params"] }) {
  const actor = await getActor();
  if (actor.kind !== "user") redirect("/login");
  const { draftId } = await params;
  let draft;
  try {
    draft = await getDraft(getDb(), actor, draftId);
  } catch (error) {
    if (error instanceof PermissionError) notFound();
    throw error;
  }
  if (draft.tripId) redirect(`/trips/${draft.tripId}`);
  const panel = (
    <ArrangementsPanel
      target={{ kind: "draft", id: draft.id }}
      items={draft.arrangements}
      conflicts={draft.conflicts}
      canEdit
      canImport
      plans={Object.fromEntries((draft.content?.arrangementPlans ?? []).map((p) => [p.arrangementId, p.plan]))}
    />
  );
  if (!draft.content) {
    const waiting = draft.arrangements.filter((a) => !a.reviewed).length;
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-5 shadow-soft lg:col-span-2" aria-label="條件">
          <p className="text-xs tracking-[0.2em] text-muted">步驟 1・條件</p>
          <h2 className="font-display text-2xl">{draft.input.destination}</h2>
          <p className="text-sm text-muted">
            從 {airportLabel(draft.input.originAirport)} 出發・{datesText(draft.input.dates)}
            {draft.input.travelers ? `・${draft.input.travelers}` : ""}
          </p>
          {draft.input.preferences && <p className="text-sm">{draft.input.preferences}</p>}
        </section>
        <div className="flex flex-col gap-2">
          <p className="text-xs tracking-[0.2em] text-muted">步驟 2・已確定的安排（可跳過）</p>
          {panel}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-xs tracking-[0.2em] text-muted">步驟 3・規劃前的提問（可跳過）</p>
          <InterviewPanel draftId={draft.id} initial={draft.interview} />
          <GenerateButton draftId={draft.id} waiting={waiting} />
        </div>
      </div>
    );
  }
  return (
    <DraftEditor
      draftId={draft.id}
      initial={draft.content}
      versions={draft.versions.map((v) => ({ version: v.version, instruction: v.instruction, createdAt: v.createdAt.toISOString(), usage: v.usage }))}
      origin={airportLabel(draft.input.originAirport)}
      usage={draft.usage}
      arrangementsPanel={panel}
      hasArrangements={draft.arrangements.some((a) => a.reviewed)}
    />
  );
}

function datesText(dates: DraftInput["dates"]) {
  if (dates.mode === "fixed") return `${shortDate(dates.departDate)} 出發、${shortDate(dates.homeDate)} 回到家`;
  return `${shortDate(dates.from)} 到 ${shortDate(dates.to)} 之間，${dates.daysMin}–${dates.daysMax} 天`;
}
