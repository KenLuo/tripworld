"use client";

import { useActionState, useState } from "react";

import { createInviteLinkAction, type InviteLinkFormState } from "./actions";

// 一次性邀請連結：產生後複製給家人。完整網址只在這時看得到（資料庫只存雜湊）。

export function InviteLinkForm({ trips, days }: { trips: { id: string; title: string }[]; days: number }) {
  const [state, action, pending] = useActionState<InviteLinkFormState, FormData>(createInviteLinkAction, {});
  const [copied, setCopied] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const url = state.token ? `${origin}/join/${state.token}` : null;

  return (
    <form action={action} className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft">
      <h2 className="font-semibold">一次性邀請連結</h2>
      <p className="text-sm text-muted">
        不必先知道對方的信箱：把連結傳給家人，對方點開後用 Google 登入，就會自動加入邀請名單；
        有選行程的，同時成為該行程的同行編輯者。連結只能用一次，{days} 天後失效。
      </p>
      <label className="flex flex-col gap-1 text-sm">
        給誰（備註，可不填）
        <input name="label" maxLength={40} autoComplete="off" className="field" placeholder="例如：媽媽" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        登入後加入的行程
        <select name="tripId" className="field" defaultValue={trips[0]?.id ?? ""}>
          <option value="">不加入行程，只加入邀請名單</option>
          {trips.map((trip) => (
            <option key={trip.id} value={trip.id}>
              {trip.title}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className="btn-primary self-start">
        {pending ? "產生中…" : "產生連結"}
      </button>
      {url && (
        <div className="flex flex-col gap-2 rounded-2xl bg-paper p-3" data-testid="invite-link-result">
          <p className="text-sm">連結已產生，離開這一頁後就看不到完整網址，請現在複製：</p>
          <input readOnly value={url} className="field text-sm" onFocus={(event) => event.currentTarget.select()} />
          <button
            type="button"
            className="btn-ghost self-start"
            onClick={async () => {
              await navigator.clipboard?.writeText(url).catch(() => undefined);
              setCopied(url);
            }}
          >
            {copied === url ? "已複製" : "複製連結"}
          </button>
        </div>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
