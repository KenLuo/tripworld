"use client";

import { useState, useTransition } from "react";

import type { SensitiveField } from "@/db/json-types";
import type { ShareLinkSummary } from "@/trip/read";

import { LinkIcon } from "../../../_ui/icons";
import { zonedTime } from "../../format";
import { createShareLinkAction, removeShareLinkAction, setShareLinkEnabledAction, setShareLinkRevealAction } from "./actions";

// 分享連結（T19）：擁有者建立密碼連結給沒有帳號的人唯讀。敏感欄位預設隱藏，可逐項開放。

export const FIELD_LABELS: Record<SensitiveField, string> = {
  confirmationCode: "訂位代號",
  seat: "座位",
  roomNumber: "房號",
  cost: "費用",
  memberNames: "成員姓名",
  recordNotes: "旅途短文與打卡",
  photos: "旅途照片",
};
const FIELDS = Object.keys(FIELD_LABELS) as SensitiveField[];

// 暫停時間給擁有者看（出發前多半在台灣），與訪客端的訊息一致，用台灣時間。
const TAIWAN = "Asia/Taipei";

function suggestPassword(length = 10) {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function shareUrl(slug: string) {
  return `${window.location.origin}/s/${slug}`;
}

export function ShareLinks({ tripId, links }: { tripId: string; links: ShareLinkSummary[] }) {
  const [label, setLabel] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState<SensitiveField[]>([]);
  const [created, setCreated] = useState<{ url: string; password: string } | null>(null);
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>({});
  const [pending, startTransition] = useTransition();

  const act = (work: () => Promise<{ error?: string; message?: string }>) =>
    startTransition(async () => setFeedback(await work()));

  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft" aria-label="分享連結" data-testid="share-links">
      <h2 className="flex items-center gap-2 font-semibold">
        <LinkIcon size={18} /> 分享連結
      </h2>
      <p className="text-xs text-muted">
        給沒有帳號的人看「帶出門看」的唯讀頁面，憑密碼進入。訂位代號、座位、房號、費用、成員姓名預設隱藏；連續輸錯 5 次會暫停 15 分鐘。
      </p>

      {links.length > 0 && (
        <ul className="flex flex-col">
          {links.map((link) => (
            <li key={link.id} className="flex flex-col gap-2 border-b border-line/70 py-3 last:border-0" data-testid="share-link">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{link.label || "未命名的連結"}</span>
                  <span className="block truncate text-xs text-muted">
                    {link.enabled ? "使用中" : "已停用"}
                    {link.lockedUntil && `・輸錯太多次，暫停到 ${zonedTime(link.lockedUntil, TAIWAN)}（台灣時間）`}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3 text-xs">
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(shareUrl(link.slug)).catch(() => undefined);
                      setFeedback({ message: `已複製連結：${shareUrl(link.slug)}` });
                    }}
                  >
                    複製連結
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    className="underline underline-offset-2"
                    onClick={() => act(() => setShareLinkEnabledAction(tripId, link.id, !link.enabled))}
                  >
                    {link.enabled ? "停用" : "重新啟用"}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    className="text-danger underline underline-offset-2"
                    onClick={() => {
                      if (!window.confirm(`刪除「${link.label || "未命名的連結"}」？拿到這個連結的人再也看不到。`)) return;
                      act(() => removeShareLinkAction(tripId, link.id));
                    }}
                  >
                    刪除
                  </button>
                </span>
              </div>
              <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-xs" disabled={pending}>
                <legend className="mb-1 text-muted">開放給這個連結看的欄位</legend>
                {FIELDS.map((field) => (
                  <label key={field} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={link.revealFields.includes(field)}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...link.revealFields, field]
                          : link.revealFields.filter((f) => f !== field);
                        act(() => setShareLinkRevealAction(tripId, link.id, next));
                      }}
                    />
                    {FIELD_LABELS[field]}
                  </label>
                ))}
              </fieldset>
            </li>
          ))}
        </ul>
      )}

      {created && (
        <div className="flex flex-col gap-1 rounded-2xl bg-paper p-3 text-sm" role="status" data-testid="share-created">
          <p className="font-medium">已建立，密碼只會顯示這一次：</p>
          <p className="break-all">
            連結：<span data-testid="share-created-url">{created.url}</span>
          </p>
          <p>
            密碼：<span className="font-mono" data-testid="share-created-password">{created.password}</span>
          </p>
        </div>
      )}

      <form
        className="flex flex-col gap-2"
        aria-label="建立分享連結"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await createShareLinkAction(tripId, { label, password, revealFields: reveal });
            if (result.error || !result.slug) {
              setFeedback({ error: result.error ?? "建立失敗" });
              return;
            }
            setCreated({ url: shareUrl(result.slug), password });
            setFeedback({});
            setLabel("");
            setPassword("");
            setReveal([]);
          });
        }}
      >
        <input className="field" placeholder="名稱（例如：給爸媽）" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} aria-label="連結名稱" />
        <div className="flex gap-2">
          <input
            className="field flex-1"
            placeholder="密碼（至少 8 個字元）"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="分享密碼"
            autoComplete="new-password"
          />
          <button type="button" className="btn-ghost shrink-0 text-sm" onClick={() => setPassword(suggestPassword())}>
            產生密碼
          </button>
        </div>
        <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <legend className="mb-1 text-muted">要開放的欄位（不勾就隱藏）</legend>
          {FIELDS.map((field) => (
            <label key={field} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={reveal.includes(field)}
                onChange={(e) => setReveal(e.target.checked ? [...reveal, field] : reveal.filter((f) => f !== field))}
              />
              {FIELD_LABELS[field]}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn-primary self-start" disabled={pending || password.length < 8}>
          建立分享連結
        </button>
      </form>

      {feedback.error && (
        <p role="alert" className="text-sm text-danger">
          {feedback.error}
        </p>
      )}
      {feedback.message && <p className="text-sm break-all text-muted">{feedback.message}</p>}
    </section>
  );
}
