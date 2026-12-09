"use client";

import { useActionState, useEffect, useState } from "react";

import type { ActionResult } from "../../action-utils";
import { refreshGeoAction } from "./actions";

export function RefreshGeoButton({ tripId, disabled }: { tripId: string; disabled: boolean }) {
  const [state, action, pending] = useActionState<ActionResult>(() => refreshGeoAction(tripId), {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <button type="submit" disabled={pending || disabled} className="btn-primary self-start">
        {pending ? "更新中…" : "更新座標"}
      </button>
      {state.message && <p className="text-sm text-ok">{state.message}</p>}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}

export type ChecklistItem = { id: string; label: string; detail?: string };

/** 要靠人確認的項目。打勾只存在這支手機或電腦上；完成後記入 HANDOFF.md。 */
export function ManualChecklist({ tripId, items }: { tripId: string; items: ChecklistItem[] }) {
  const storageKey = `tripworld:preflight:${tripId}`;
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 讀取瀏覽器儲存只能在掛載後
      if (Array.isArray(saved)) setDone(saved.filter((v): v is string => typeof v === "string"));
    } catch {
      // 讀不到就從頭開始
    }
  }, [storageKey]);
  const toggle = (id: string) => {
    const next = done.includes(id) ? done.filter((d) => d !== id) : [...done, id];
    setDone(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };
  return (
    <ul className="flex flex-col gap-3" aria-label="人工確認清單">
      {items.map((item) => (
        <li key={item.id}>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 size-4" checked={done.includes(item.id)} onChange={() => toggle(item.id)} />
            <span>
              <span className="font-medium">{item.label}</span>
              {item.detail && <span className="block text-sm text-muted">{item.detail}</span>}
            </span>
          </label>
        </li>
      ))}
      <li className="text-sm text-muted">
        已完成 {items.filter((i) => done.includes(i.id)).length} / {items.length}
      </li>
    </ul>
  );
}
