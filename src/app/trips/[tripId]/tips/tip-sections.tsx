"use client";

import { useState, useTransition } from "react";

import type { TripTipSection } from "@/trip/read";

import { LinkedText } from "../../../_ui/linked-text";
import { addTipSectionAction, moveTipSectionAction, removeTipSectionAction, type TipSectionInput, updateTipSectionAction } from "./actions";

// 行程資訊（T21）：每個區塊有標題、當地語言標題、引言與條目（條目可有小標題）。
// TipSectionView 也給閱覽頁用（唯讀）。

export function TipSectionView({ section }: { section: Pick<TripTipSection, "title" | "localTitle" | "lead" | "items"> }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      {section.lead && <LinkedText text={section.lead} className="block whitespace-pre-line text-ink/90" />}
      {section.items.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {section.items.map((item, index) => (
            <li key={index} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
              <span>
                {item.label && <span className="mr-1.5 font-semibold">{item.label}</span>}
                <LinkedText text={item.text} className="whitespace-pre-line" />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TipSections({ tripId, sections, canEdit }: { tripId: string; sections: TripTipSection[]; canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const act = (work: () => Promise<{ error?: string }>, done?: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (result.error) setError(result.error);
      else done?.();
    });
  };

  return (
    <section className="flex flex-col gap-4" aria-label="行程資訊" data-testid="tips">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl">行程資訊</h2>
          <p className="text-sm text-muted">交通建議、主題資訊、小提醒。帶出門看的閱覽頁也看得到。</p>
        </div>
        {canEdit && !adding && (
          <button type="button" className="btn-primary text-sm" onClick={() => setAdding(true)}>
            新增區塊
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {adding && (
        <TipForm
          submitLabel="新增"
          pending={pending}
          onCancel={() => setAdding(false)}
          onSubmit={(value) => act(() => addTipSectionAction(tripId, value), () => setAdding(false))}
        />
      )}
      {sections.length === 0 && !adding && (
        <p className="rounded-3xl border border-dashed border-line p-8 text-center text-sm text-muted">還沒有行程資訊。</p>
      )}
      <ol className="flex flex-col gap-4">
        {sections.map((section, index) => (
          <SectionCard
            key={section.id}
            section={section}
            canEdit={canEdit}
            pending={pending}
            first={index === 0}
            last={index === sections.length - 1}
            onSave={(value, done) => act(() => updateTipSectionAction(tripId, section.id, value), done)}
            onMove={(direction) => act(() => moveTipSectionAction(tripId, section.id, direction))}
            onRemove={() => {
              if (window.confirm(`刪除「${section.title}」？`)) act(() => removeTipSectionAction(tripId, section.id));
            }}
          />
        ))}
      </ol>
    </section>
  );
}

function SectionCard({
  section,
  canEdit,
  pending,
  first,
  last,
  onSave,
  onMove,
  onRemove,
}: {
  section: TripTipSection;
  canEdit: boolean;
  pending: boolean;
  first: boolean;
  last: boolean;
  onSave: (value: TipSectionInput, done: () => void) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li>
        <TipForm
          initial={section}
          submitLabel="儲存"
          pending={pending}
          onCancel={() => setEditing(false)}
          onSubmit={(value) => onSave(value, () => setEditing(false))}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft" data-testid="tip-section">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-display text-xl" data-testid="tip-title">
          {section.title}
          {section.localTitle && <span className="ml-2 text-sm text-muted">{section.localTitle}</span>}
        </h3>
        {canEdit && (
          <span className="flex flex-wrap gap-2 text-xs">
            <button type="button" disabled={pending || first} onClick={() => onMove(-1)} className="text-muted underline underline-offset-2 disabled:opacity-40" aria-label={`把「${section.title}」往前移`}>
              上移
            </button>
            <button type="button" disabled={pending || last} onClick={() => onMove(1)} className="text-muted underline underline-offset-2 disabled:opacity-40" aria-label={`把「${section.title}」往後移`}>
              下移
            </button>
            <button type="button" onClick={() => setEditing(true)} className="text-muted underline underline-offset-2" aria-label={`編輯「${section.title}」`}>
              編輯
            </button>
            <button type="button" disabled={pending} onClick={onRemove} className="text-muted underline underline-offset-2 hover:text-danger" aria-label={`刪除「${section.title}」`}>
              刪除
            </button>
          </span>
        )}
      </header>
      <TipSectionView section={section} />
    </li>
  );
}

function TipForm({
  initial,
  submitLabel,
  pending,
  onCancel,
  onSubmit,
}: {
  initial?: TripTipSection;
  submitLabel: string;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (value: TipSectionInput) => void;
}) {
  const [value, setValue] = useState<TipSectionInput>({
    title: initial?.title ?? "",
    localTitle: initial?.localTitle ?? "",
    lead: initial?.lead ?? "",
    items: initial?.items.map((i) => ({ label: i.label ?? "", text: i.text })) ?? [{ label: "", text: "" }],
  });
  const setItem = (index: number, patch: Partial<TipSectionInput["items"][number]>) =>
    setValue({ ...value, items: value.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) });

  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-brand/40 bg-card p-5 shadow-soft"
      aria-label="行程資訊區塊"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(value);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          標題
          <input className="field" value={value.title} onChange={(e) => setValue({ ...value, title: e.target.value })} required maxLength={60} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          當地語言標題（可留空）
          <input className="field" value={value.localTitle} onChange={(e) => setValue({ ...value, localTitle: e.target.value })} maxLength={60} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        引言（可留空）
        <textarea className="field min-h-16" value={value.lead} onChange={(e) => setValue({ ...value, lead: e.target.value })} maxLength={1000} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm">條目</legend>
        {value.items.map((item, index) => (
          <div key={index} className="flex flex-col gap-2 rounded-2xl bg-paper p-3 sm:flex-row">
            <input
              className="field sm:w-32"
              placeholder="小標題（可留空）"
              aria-label={`第 ${index + 1} 條的小標題`}
              value={item.label}
              onChange={(e) => setItem(index, { label: e.target.value })}
              maxLength={40}
            />
            <textarea
              className="field min-h-10 flex-1"
              placeholder="內容"
              aria-label={`第 ${index + 1} 條的內容`}
              value={item.text}
              onChange={(e) => setItem(index, { text: e.target.value })}
              maxLength={1000}
            />
            <button
              type="button"
              className="btn-ghost self-start text-xs"
              onClick={() => setValue({ ...value, items: value.items.filter((_, i) => i !== index) })}
              aria-label={`刪除第 ${index + 1} 條`}
            >
              刪除
            </button>
          </div>
        ))}
        <button type="button" className="btn-ghost self-start text-sm" onClick={() => setValue({ ...value, items: [...value.items, { label: "", text: "" }] })}>
          加一條
        </button>
      </fieldset>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost text-sm" onClick={onCancel}>
          取消
        </button>
        <button type="submit" className="btn-primary text-sm" disabled={pending}>
          {pending ? "儲存中…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
