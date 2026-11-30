"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";

import type { WishRow } from "@/wishes/wishes";

import { PinIcon, PlusIcon, StarIcon } from "../_ui/icons";
import type { ActionResult } from "../trips/action-utils";
import { addWishAction, removeWishAction, updateWishAction } from "./actions";

type Wish = Omit<WishRow, "createdAt"> & { createdAt: string };

const STATUS_LABELS = { open: "想去", scheduled: "已排入行程", done: "去過了" } as const;
type StatusFilter = "all" | keyof typeof STATUS_LABELS;

const splitTags = (value: string) => value.split(/[,，、\s]+/).filter(Boolean);

function mapsLink(wish: Wish) {
  const name = wish.place?.name ?? wish.rawInput;
  const base = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`;
  return wish.place?.verification === "verified" && wish.place.providerPlaceId
    ? `${base}&query_place_id=${encodeURIComponent(wish.place.providerPlaceId)}`
    : base;
}

export function WishList({ wishes }: { wishes: Wish[] }) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [tag, setTag] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<ActionResult>({});
  const [pending, startTransition] = useTransition();

  const act = (request: () => Promise<ActionResult>, after?: () => void) =>
    startTransition(async () => {
      const result = await request();
      setFeedback(result);
      if (!result.error) after?.();
    });

  const allTags = useMemo(() => [...new Set(wishes.flatMap((w) => w.tags))].sort(), [wishes]);
  const visible = wishes.filter((w) => (status === "all" || w.status === status) && (!tag || w.tags.includes(tag)));
  const toggle = (id: string) => setSelected((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const stillSelected = selected.filter((id) => wishes.some((w) => w.id === id));

  return (
    <div className="flex flex-col gap-6 pb-24">
      <AddWishForm pending={pending} onAdd={(input, done) => act(() => addWishAction(input), done)} />
      {feedback.error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {feedback.error}
        </p>
      )}
      {feedback.message && <p className="rounded-2xl bg-card p-3 text-sm text-muted" data-testid="wish-notice">{feedback.message}</p>}

      <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="篩選">
        {(["all", "open", "scheduled", "done"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            onClick={() => setStatus(value)}
            className={`rounded-full px-3 py-1.5 ${status === value ? "bg-brand text-brand-ink" : "border border-line bg-card"}`}
          >
            {value === "all" ? `全部 ${wishes.length}` : `${STATUS_LABELS[value]} ${wishes.filter((w) => w.status === value).length}`}
          </button>
        ))}
        {allTags.length > 0 && <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />}
        {allTags.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tag === t}
            onClick={() => setTag(tag === t ? null : t)}
            className={`rounded-full px-3 py-1.5 ${tag === t ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
          >
            #{t}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-line p-10 text-center text-muted">
          {wishes.length === 0 ? "還沒有條目。在上面寫下第一個想去的地方吧。" : "沒有符合篩選的條目。"}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((wish) => (
            <WishCard
              key={wish.id}
              wish={wish}
              selected={selected.includes(wish.id)}
              onToggle={() => toggle(wish.id)}
              act={act}
            />
          ))}
        </ul>
      )}

      {stillSelected.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <span className="text-sm">已勾選 {stillSelected.length} 個條目</span>
            <span className="flex items-center gap-2">
              <button type="button" onClick={() => setSelected([])} className="text-sm text-muted underline underline-offset-4">
                取消
              </button>
              <Link href={`/trips/new?wishes=${stillSelected.join(",")}`} className="btn-primary text-sm">
                用這些開始建立行程
              </Link>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function AddWishForm({
  pending,
  onAdd,
}: {
  pending: boolean;
  onAdd: (input: { text: string; note?: string; tags?: string[] }, done: () => void) => void;
}) {
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        onAdd({ text, note, tags: splitTags(tags) }, () => {
          setText("");
          setNote("");
        });
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">想去哪裡？</span>
        <input
          className="field text-lg"
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          placeholder="例如：想去辛特拉的佩納宮，或貼上 Google 地圖分享連結"
          aria-label="想去的地方"
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input className="field" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="標籤，以逗號分隔：城堡, 夜景" aria-label="標籤" />
        <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="備註（為什麼想去、誰推薦的）" aria-label="備註" />
      </div>
      <button type="submit" disabled={pending} className="btn-primary flex items-center justify-center gap-1.5 self-end">
        <PlusIcon size={16} /> {pending ? "整理中…" : "加入清單"}
      </button>
    </form>
  );
}

function WishCard({
  wish,
  selected,
  onToggle,
  act,
}: {
  wish: Wish;
  selected: boolean;
  onToggle: () => void;
  act: (request: () => Promise<ActionResult>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [tags, setTags] = useState(wish.tags.join(", "));
  const title = wish.place?.name ?? wish.rawInput;
  return (
    <li
      className={`flex flex-col gap-3 rounded-3xl border bg-card p-5 shadow-soft ${selected ? "border-brand ring-2 ring-brand/30" : "border-line"}`}
      data-testid="wish"
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          className="mt-1.5 h-4 w-4 accent-[var(--brand)]"
          aria-label={`勾選「${title}」`}
        />
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl leading-snug" data-testid="wish-title">
            {title}
          </p>
          {wish.place && title !== wish.rawInput && <p className="text-sm text-muted">{wish.rawInput}</p>}
          {wish.note && <p className="mt-1 text-sm text-ink/80">{wish.note}</p>}
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs ${wish.status === "scheduled" ? "bg-brand text-brand-ink" : wish.status === "done" ? "bg-ink text-paper" : "bg-paper text-muted"}`}
          data-testid="wish-status"
        >
          {STATUS_LABELS[wish.status]}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <a href={mapsLink(wish)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-muted underline underline-offset-2 hover:text-ink">
          <PinIcon size={13} /> 地圖
        </a>
        {wish.place?.verification !== "verified" && <span className="rounded-full bg-paper px-1.5 text-muted">未驗證</span>}
        {wish.tags.map((t) => (
          <span key={t} className="rounded-full bg-paper px-2 py-0.5 text-muted">
            #{t}
          </span>
        ))}
      </div>

      {editing ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            act(() => updateWishAction(wish.id, { tags: splitTags(tags) }));
            setEditing(false);
          }}
        >
          <input className="field min-w-0 flex-1 text-sm" value={tags} onChange={(e) => setTags(e.target.value)} aria-label="編輯標籤" />
          <button type="submit" className="btn-ghost text-sm">
            儲存
          </button>
        </form>
      ) : (
        <div className="mt-auto flex flex-wrap gap-3 text-xs text-muted">
          <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-2 hover:text-ink">
            編輯標籤
          </button>
          {wish.status !== "scheduled" && (
            <button
              type="button"
              onClick={() => act(() => updateWishAction(wish.id, { status: wish.status === "done" ? "open" : "done" }))}
              className="flex items-center gap-0.5 underline underline-offset-2 hover:text-ink"
            >
              <StarIcon size={12} /> {wish.status === "done" ? "改回想去" : "標記去過了"}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`刪除「${title}」？`)) act(() => removeWishAction(wish.id));
            }}
            className="underline underline-offset-2 hover:text-danger"
          >
            刪除
          </button>
        </div>
      )}
    </li>
  );
}
