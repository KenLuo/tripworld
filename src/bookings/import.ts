import { addDraftArrangements, assertOpenDraft } from "@/ai/draft";
import type { Actor } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { TripRuleError } from "@/trip/core";

import { type ArrangementDeps, recordArrangement } from "./bookings";
import { type ImportSource, parseConfirmation, type ParseModel } from "./parse";

// 匯入一份確認信：解析後存成「待核對」的安排（草案或行程），回傳摘要給畫面顯示。

export type ImportDeps = ArrangementDeps & { model: ParseModel | null; now?: () => Date };

export async function importConfirmation(
  db: Db,
  deps: ImportDeps,
  actor: Actor,
  target: { kind: "draft" | "trip"; id: string },
  source: ImportSource,
) {
  const parsed =
    target.kind === "draft"
      ? await parseConfirmation(db, deps, actor, { kind: "draft", draftId: target.id, ownerId: await assertOpenDraft(db, actor, target.id) }, source)
      : await parseConfirmation(db, deps, actor, { kind: "trip", tripId: target.id }, source);
  if (actor.kind !== "user") throw new TripRuleError("請先登入");
  if (parsed.arrangements.length) {
    if (target.kind === "draft") {
      await addDraftArrangements(db, actor, target.id, parsed.arrangements, "parsed");
    } else {
      for (const a of parsed.arrangements) {
        await recordArrangement(db, deps, target.id, actor.userId, a, { source: "parsed", reviewed: false });
      }
    }
  }
  return {
    added: parsed.arrangements.map((a) => a.title),
    skipped: parsed.skipped,
    message: parsed.message,
  };
}
