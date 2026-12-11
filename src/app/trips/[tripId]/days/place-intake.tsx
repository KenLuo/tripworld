"use client";

import { useEffect, useState } from "react";

import type { IntakeDraft } from "@/ai/intake";

import { BusyOverlay } from "../../../_ui/busy-overlay";
import { SparkleIcon } from "../../../_ui/icons";
import type { ActionResult } from "../../action-utils";
import { analyzePlaceAction } from "../../ai-actions";
import { addItemAction } from "./actions";
import { ItemForm, type MoveTarget } from "./item-form";

// 未排入的「貼上連結或文字，由 AI 分析」：AI 整理出名稱、地點、時間與說明，
// 彈出視窗給使用者確認與修改（含排在哪一天、時段或確切時間），按加入才寫入。

export function PlaceIntake({
  tripId,
  lines,
  moveOptions,
  unscheduled,
  act,
  showError,
}: {
  tripId: string;
  lines: Record<string, { id: string; name: string }>;
  moveOptions: MoveTarget[];
  /** 選單中代表「未排入」的值。 */
  unscheduled: string;
  act: (request: () => Promise<ActionResult>) => void;
  showError: (message: string) => void;
}) {
  const [input, setInput] = useState("");
  const [working, setWorking] = useState(false);
  const [draft, setDraft] = useState<IntakeDraft | null>(null);

  const analyze = async () => {
    const value = input.trim();
    if (!value) return;
    setWorking(true);
    try {
      const result = await analyzePlaceAction(tripId, value);
      if (result.error) showError(result.error);
      else if (result.draft) setDraft(result.draft);
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3" aria-label="貼上連結由 AI 分析">
      <p className="text-xs text-muted">
        貼上任何連結（景點官網、文章、Google 地圖）或一段文字，AI 會讀內容整理出名稱、地點、時間與說明，確認後再加入。
      </p>
      <input
        className="field text-sm"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="貼上連結或景點資訊"
        aria-label="要加入的連結或文字"
        disabled={working}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary inline-flex items-center gap-1 text-sm" disabled={working || !input.trim()} onClick={analyze}>
          <SparkleIcon size={14} /> AI 分析
        </button>
      </div>
      <BusyOverlay show={working} message="AI 讀取內容並整理中，約需半分鐘…" hint="完成前請先不要離開這一頁" />
      {draft && (
        <IntakeDialog
          draft={draft}
          lines={lines}
          moveOptions={moveOptions}
          unscheduled={unscheduled}
          onClose={() => setDraft(null)}
          onConfirm={(variantId, fields, label) => {
            act(async () => {
              const result = await addItemAction(tripId, variantId, fields);
              if (result.error) return result;
              return { message: `已把「${fields.title}」加入${label}${result.message ? `（${result.message}）` : ""}` };
            });
            setDraft(null);
            setInput("");
          }}
        />
      )}
    </div>
  );
}

function IntakeDialog({
  draft,
  lines,
  moveOptions,
  unscheduled,
  onClose,
  onConfirm,
}: {
  draft: IntakeDraft;
  lines: Record<string, { id: string; name: string }>;
  moveOptions: MoveTarget[];
  unscheduled: string;
  onClose: () => void;
  onConfirm: (variantId: string | null, fields: Parameters<typeof addItemAction>[2], label: string) => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const current = draft.variantId ?? unscheduled;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="確認後加入"
        className="flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-t-3xl bg-paper p-4 shadow-soft sm:rounded-3xl"
      >
        <p className="text-sm font-medium">確認後加入</p>
        <p className="text-xs text-muted">內容由 AI 從連結或文字整理，請核對名稱、地點與時間，可直接修改；選好要排在哪一天與時段（或確切時間）後按加入。</p>
        {draft.notice && (
          <p role="status" className="rounded-2xl bg-season-bg p-3 text-sm text-season-deep">
            {draft.notice}
          </p>
        )}
        {draft.reason && <p className="rounded-2xl bg-card p-3 text-sm">{draft.reason}</p>}
        <ItemForm
          initial={{ kind: draft.kind, title: draft.title, description: draft.description, time: draft.time, placeName: draft.place }}
          lines={lines}
          moveTargets={{ current, options: moveOptions }}
          submitLabel="加入"
          onCancel={onClose}
          onSubmit={(fields, moveTo) => {
            const target = moveTo ?? current;
            const label = target === unscheduled ? "未排入" : ` ${moveOptions.find((o) => o.value === target)?.label ?? ""}`;
            // 地點欄位沒改時表單不送，這裡補上 AI 整理的地點。
            const place = fields.place === undefined ? draft.place || null : fields.place;
            onConfirm(target === unscheduled ? null : target, { ...fields, place }, label);
          }}
        />
      </div>
    </div>
  );
}
