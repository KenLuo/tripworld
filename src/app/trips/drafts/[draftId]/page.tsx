import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getDraft } from "@/ai/draft";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { airportLabel } from "@/places/airports";

import { DraftEditor } from "./draft-editor";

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
  return (
    <DraftEditor
      draftId={draft.id}
      initial={draft.content}
      versions={draft.versions.map((v) => ({ version: v.version, instruction: v.instruction, createdAt: v.createdAt.toISOString(), usage: v.usage }))}
      origin={airportLabel(draft.input.originAirport)}
      usage={draft.usage}
    />
  );
}
