"use client";

import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";

import type { DayItem, TripDays } from "@/trip/read";

import { CloudIcon, GripIcon, PinIcon, PlusIcon, StarIcon, TrainIcon } from "../../../_ui/icons";
import { seasonClass, seasonName, seasonOf } from "../../../_ui/season";
import type { ActionResult } from "../../action-utils";
import { describeArrival, mapsLink, shortDate } from "../../format";
import {
  addItemAction,
  addVariantAction,
  type ItemFields,
  moveItemAction,
  removeItemAction,
  removeVariantAction,
  setPrimaryVariantAction,
  updateItemAction,
  updateVariantAction,
} from "./actions";
import { AiConsult } from "./ai-consult";
import { AiDailyPanel } from "./ai-daily";
import { ItemForm, type MoveTarget } from "./item-form";
import { KIND_META } from "./kinds";
import { groupByPeriod, PERIOD_LABELS, PERIOD_SLOT, type Period, timeLabel } from "./periods";

type Segment = TripDays["segments"][number];
type Day = Segment["days"][number];
type Variant = Day["variants"][number];
type Ctx = {
  tripId: string;
  canEdit: boolean;
  canUseAi: boolean;
  places: TripDays["places"];
  lines: TripDays["lines"];
  moveOptions: MoveTarget[];
  act: (request: () => Promise<ActionResult>) => void;
};

const UNSCHEDULED = "unscheduled";
const CARD_KINDS = new Set(["sight", "activity", "meal", "shopping"]);

export function DaysView({ data, initialDate }: { data: TripDays; initialDate?: string }) {
  const days = useMemo(
    () =>
      data.segments.flatMap((segment) =>
        segment.days.map((day) => ({ ...day, segment, season: seasonOf(day.date, data.trip.timezone) })),
      ),
    [data],
  );
  const [selectedId, setSelectedId] = useState(() => days.find((d) => d.date === initialDate)?.id ?? days[0]?.id);
  const selectedIndex = Math.max(0, days.findIndex((d) => d.id === selectedId));
  const day = days[selectedIndex];
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, startTransition] = useTransition();

  // 記住目前看的那一天（網址帶 ?day=），重新整理或分享連結時回到同一天。
  useEffect(() => {
    if (!day) return;
    const url = new URL(window.location.href);
    url.searchParams.set("day", day.date);
    window.history.replaceState(null, "", url);
  }, [day]);

  const moveOptions: MoveTarget[] = [
    ...days.map((d, i) => ({ value: d.variants.find((v) => v.isPrimary)!.id, label: `Day ${i + 1}・${shortDate(d.date)}・${d.segment.city.name}` })),
    { value: UNSCHEDULED, label: "未排入（暫存區）" },
  ];
  const ctx: Ctx = {
    tripId: data.trip.id,
    canEdit: data.access.canEdit,
    canUseAi: data.access.canUseAi,
    places: data.places,
    lines: data.lines,
    moveOptions,
    act: (request) => {
      setError(null);
      setNotice(null);
      startTransition(async () => {
        const result = await request();
        if (result.error) setError(result.error);
        else if (result.message) setNotice(result.message);
      });
    },
  };

  if (!day) return <p className="text-muted">這趟行程還沒有任何一天。</p>;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_300px] xl:gap-8">
      <DayNav days={days} selectedId={day.id} onSelect={setSelectedId} />
      <section className={`${seasonClass(day.season)} flex min-w-0 flex-col gap-5`} aria-label="當日行程">
        <DayHeader day={day} index={selectedIndex} saving={saving} />
        {error && (
          <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p className="rounded-2xl bg-season-bg p-3 text-sm text-season-deep" data-testid="notice">
            {notice}
          </p>
        )}
        {data.access.canUseAi && (
          <AiDailyPanel
            key={`ai-${day.id}`}
            tripId={data.trip.id}
            dayId={day.id}
            segmentId={day.segment.id}
            city={day.segment.city.name}
            segmentDays={day.segment.days.length}
          />
        )}
        <DayVariants key={day.id} day={day} ctx={ctx} />
        <div className="flex justify-between text-sm">
          {selectedIndex > 0 ? (
            <button type="button" className="btn-ghost" onClick={() => setSelectedId(days[selectedIndex - 1].id)}>
              ← 前一天
            </button>
          ) : (
            <span />
          )}
          {selectedIndex < days.length - 1 && (
            <button type="button" className="btn-ghost" onClick={() => setSelectedId(days[selectedIndex + 1].id)}>
              後一天 →
            </button>
          )}
        </div>
      </section>
      <UnscheduledTray items={data.unscheduled} day={day} ctx={ctx} />
    </div>
  );
}

// ---------- 日期導覽：手機為橫向捲動的日期籤，電腦為依城市分組的直列 ----------

type NavDay = Day & { segment: Segment; season: ReturnType<typeof seasonOf> };

function DayNav({ days, selectedId, onSelect }: { days: NavDay[]; selectedId: string; onSelect: (id: string) => void }) {
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selectedId]);

  return (
    <nav aria-label="選擇日期" className="min-w-0 lg:sticky lg:top-20 lg:self-start">
      <ol className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:max-h-[calc(100vh-6rem)] lg:flex-col lg:gap-1 lg:overflow-y-auto lg:px-0">
        {days.map((day, index) => {
          const selected = day.id === selectedId;
          const firstOfSegment = day.dayIndex === 0;
          return (
            <li key={day.id} className={`${seasonClass(day.season)} shrink-0`}>
              {firstOfSegment && (
                <p className="mt-3 mb-1 hidden px-3 text-xs tracking-wide text-season-deep lg:block">
                  {day.segment.city.name}・{seasonName(day.season)}
                </p>
              )}
              <button
                type="button"
                ref={selected ? selectedRef : undefined}
                onClick={() => onSelect(day.id)}
                aria-current={selected ? "date" : undefined}
                data-testid="day-tab"
                className={`flex w-full flex-col rounded-2xl px-3 py-2 text-left transition-colors duration-150 lg:flex-row lg:items-baseline lg:gap-2 ${
                  selected ? "bg-season-soft text-season-deep" : "bg-card hover:bg-season-bg lg:bg-transparent"
                }`}
              >
                <span className="text-xs text-muted lg:w-11">Day {index + 1}</span>
                <span className="text-sm font-medium whitespace-nowrap">{shortDate(day.date)}</span>
                <span className="text-xs text-muted lg:hidden">{day.segment.city.name}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ---------- 當日標題與天氣 ----------

function DayHeader({ day, index, saving }: { day: NavDay; index: number; saving: boolean }) {
  const weather = day.weather;
  return (
    <header className="flex flex-col gap-3 rounded-3xl bg-[linear-gradient(135deg,var(--s-soft),var(--s-bg)_70%)] p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-season-deep">
          Day {index + 1}・{day.segment.city.name}第 {day.dayIndex + 1} 天・{seasonName(day.season)}
        </p>
        <span className="text-xs text-muted" aria-live="polite" data-testid="save-status">
          {saving ? "儲存中…" : ""}
        </span>
      </div>
      <h2 className="font-display text-3xl sm:text-4xl" data-testid="day-date">
        {shortDate(day.date)}
      </h2>
      {weather && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink/80">
          <CloudIcon size={18} />
          <span>
            {Math.round(weather.highC)}° / {Math.round(weather.lowC)}°・降雨 {weather.rainProbability}%
          </span>
          {weather.advice && <span className="text-muted">{weather.advice}</span>}
          <span className="w-full text-xs text-muted">
            資料來源：{weather.provider}，取得於 {new Date(weather.fetchedAt).toLocaleDateString("zh-TW")}
          </span>
        </div>
      )}
    </header>
  );
}

// ---------- 版本（主行程與備案） ----------

function DayVariants({ day, ctx }: { day: NavDay; ctx: Ctx }) {
  const primary = day.variants.find((v) => v.isPrimary) ?? day.variants[0];
  const [selectedId, setSelectedId] = useState(primary.id);
  const variant = day.variants.find((v) => v.id === selectedId) ?? primary;
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      {(day.variants.length > 1 || ctx.canEdit) && (
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="版本">
          {day.variants.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={v.id === variant.id}
              onClick={() => setSelectedId(v.id)}
              className={`rounded-full px-4 py-1.5 text-sm ${v.id === variant.id ? "bg-season-deep text-paper" : "border border-line bg-card text-ink/80"}`}
            >
              {v.label}
              {v.isPrimary && day.variants.length > 1 ? "（採用中）" : ""}
            </button>
          ))}
          {ctx.canEdit && !adding && (
            <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm text-muted hover:text-ink">
              <PlusIcon size={14} /> 新增備案
            </button>
          )}
        </div>
      )}
      {adding && <AddVariantForm dayId={day.id} ctx={ctx} onDone={() => setAdding(false)} />}
      <VariantPanel key={variant.id} variant={variant} ctx={ctx} />
    </div>
  );
}

function AddVariantForm({ dayId, ctx, onDone }: { dayId: string; ctx: Ctx; onDone: () => void }) {
  const [label, setLabel] = useState("備案");
  const [condition, setCondition] = useState("");
  const [summary, setSummary] = useState("");
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        ctx.act(() => addVariantAction(ctx.tripId, dayId, { label, condition, summary }));
        onDone();
      }}
    >
      <p className="text-sm font-semibold">新增備案</p>
      <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} required aria-label="備案名稱" />
      <input className="field" value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="什麼情況用這個備案，例如「下雨時」" aria-label="適用條件" />
      <textarea className="field" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="說明（可只寫說明，不排項目）" aria-label="備案說明" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost text-sm">
          取消
        </button>
        <button type="submit" className="btn-primary text-sm">
          新增
        </button>
      </div>
    </form>
  );
}

function VariantPanel({ variant, ctx }: { variant: Variant; ctx: Ctx }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(variant.title ?? "");
  const [summary, setSummary] = useState(variant.summary ?? "");
  const groups = groupByPeriod(variant.items);
  const [addingTo, setAddingTo] = useState<Period | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        {editing ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              ctx.act(() => updateVariantAction(ctx.tripId, variant.id, { title, summary }));
              setEditing(false);
            }}
          >
            <input className="field text-lg" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="當日標題" aria-label="當日標題" />
            <textarea className="field" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="當日說明" aria-label="當日說明" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="btn-ghost text-sm">
                取消
              </button>
              <button type="submit" className="btn-primary text-sm">
                儲存
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-2xl" data-testid="variant-title">
                {variant.title ?? (variant.isPrimary ? "尚未命名的一天" : variant.label)}
              </h3>
              {ctx.canEdit && (
                <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-sm text-muted underline underline-offset-4 hover:text-ink">
                  編輯
                </button>
              )}
            </div>
            {variant.localTitle && <p className="font-display text-muted">{variant.localTitle}</p>}
            {variant.summary && <p className="text-ink/80">{variant.summary}</p>}
          </>
        )}
        {!variant.isPrimary && (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-season-bg p-3 text-sm">
            {variant.condition && <span className="text-season-deep">適用：{variant.condition}</span>}
            {ctx.canEdit && (
              <span className="ml-auto flex gap-2">
                <button type="button" className="btn-ghost text-sm" onClick={() => ctx.act(() => setPrimaryVariantAction(ctx.tripId, variant.id))}>
                  改用這個版本
                </button>
                <button
                  type="button"
                  className="text-sm text-muted underline underline-offset-2 hover:text-danger"
                  onClick={() => {
                    if (window.confirm(`刪除「${variant.label}」？底下的項目會回到未排入。`)) {
                      ctx.act(() => removeVariantAction(ctx.tripId, variant.id));
                    }
                  }}
                >
                  刪除備案
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {groups.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">
          {variant.isPrimary ? "這一天還沒有安排。" : "這個備案只有說明，沒有排項目。"}
        </p>
      )}

      <OrderedItems variant={variant} ctx={ctx} />

      {ctx.canEdit &&
        (addingTo ? (
          <ItemForm
            initial={{ time: addingTo === "anytime" ? null : { type: "slot", slot: PERIOD_SLOT[addingTo] } }}
            lines={ctx.lines}
            submitLabel="新增"
            onCancel={() => setAddingTo(null)}
            onSubmit={(fields) => {
              ctx.act(() => addItemAction(ctx.tripId, variant.id, fields));
              setAddingTo(null);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">新增到：</span>
            {(["morning", "noon", "afternoon", "evening", "night", "all_day"] as const).map((period) => (
              <button
                key={period}
                type="button"
                onClick={() => setAddingTo(period)}
                className="flex items-center gap-1 rounded-full border border-line bg-card px-3 py-1 text-sm hover:border-season-accent"
              >
                <PlusIcon size={12} />
                {PERIOD_LABELS[period]}
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}

// ---------- 依時段分組的項目，可在同一時段內拖曳排序 ----------

type Group = ReturnType<typeof groupByPeriod<DayItem>>[number];

function OrderedItems({ variant, ctx }: { variant: Variant; ctx: Ctx }) {
  // 拖曳後先在畫面上換好順序，伺服器完成後以伺服器結果為準。
  const [items, reorder] = useOptimistic(variant.items, (_current, next: DayItem[]) => next);
  const groups = groupByPeriod(items);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (group: Group) => ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = group.items.map((i) => i.id);
    const reordered = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    // 換算成整個版本（依 order 排序）中的位置。
    const full = [...items].sort((a, b) => a.order - b.order).filter((i) => i.id !== active.id);
    const at = reordered.indexOf(String(active.id));
    const next = reordered[at + 1];
    const prev = reordered[at - 1];
    const toIndex = next ? full.findIndex((i) => i.id === next) : full.findIndex((i) => i.id === prev) + 1;
    const moved = items.find((i) => i.id === active.id)!;
    full.splice(toIndex, 0, moved);
    const optimistic = full.map((item, order) => ({ ...item, order }));
    ctx.act(async () => {
      reorder(optimistic);
      return moveItemAction(ctx.tripId, String(active.id), variant.id, toIndex);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.period} aria-label={PERIOD_LABELS[group.period]} data-testid={`period-${group.period}`}>
          <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold tracking-wide text-season-deep">
            <span className="h-px w-4 bg-season-accent" aria-hidden="true" />
            {PERIOD_LABELS[group.period]}
          </h4>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd(group)}>
            <SortableContext items={group.items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <ol className="flex flex-col gap-2.5">
                {group.items.map((item) => (
                  <ItemCard key={item.id} item={item} variantId={variant.id} ctx={ctx} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        </section>
      ))}
    </div>
  );
}

function ItemCard({ item, variantId, ctx }: { item: DayItem; variantId: string; ctx: Ctx }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !ctx.canEdit || editing,
  });
  const meta = KIND_META[item.kind];
  const place = item.placeId ? ctx.places[item.placeId] : null;
  const choices = (item.choicePlaceIds ?? []).map((id) => ctx.places[id]?.name ?? "（未知地點）");
  const arrival = describeArrival(item.arrival, ctx.lines);
  const time = timeLabel(item.time, true);

  if (editing) {
    return (
      <li>
        <ItemForm
          initial={{ ...item, kind: item.kind, placeName: place?.name }}
          lines={ctx.lines}
          moveTargets={{ current: variantId, options: ctx.moveOptions }}
          submitLabel="儲存"
          onCancel={() => setEditing(false)}
          onSubmit={(fields, moveTo) => {
            ctx.act(async () => {
              const result = await updateItemAction(ctx.tripId, item.id, fields);
              if (result.error || !moveTo) return result;
              return moveItemAction(ctx.tripId, item.id, moveTo === UNSCHEDULED ? null : moveTo);
            });
            setEditing(false);
          }}
        />
      </li>
    );
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group relative flex gap-3 rounded-2xl border bg-card p-3.5 shadow-soft sm:p-4 ${
        item.isKey ? "border-season-accent" : "border-line"
      } ${isDragging ? "z-10 ring-2 ring-season-accent" : ""}`}
      data-testid="item"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-season-soft text-season-deep" title={meta.label}>
        <meta.Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          {time && <span className="text-sm font-semibold text-season-deep tabular-nums">{time}</span>}
          <span className="font-medium" data-testid="item-title">
            {item.title}
          </span>
          {item.isKey && (
            <span className="inline-flex items-center gap-0.5 text-xs text-season-deep">
              <StarIcon size={12} filled /> 重點
            </span>
          )}
        </div>
        {place && (
          <p className="mt-0.5 flex min-w-0 items-center gap-1 text-sm text-muted">
            <PinIcon size={14} className="shrink-0" />
            <a
              href={mapsLink(place)}
              target="_blank"
              rel="noreferrer"
              className="truncate underline decoration-line underline-offset-2 hover:text-ink"
              title="在 Google 地圖查看"
            >
              {place.name}
              {place.localName && place.localName !== place.name && `・${place.localName}`}
            </a>
            {!place.verified && <span className="shrink-0 rounded-full bg-paper px-1.5 text-[11px]">未驗證</span>}
            {CARD_KINDS.has(item.kind) && (
              <Link href={`/trips/${ctx.tripId}/places#place-${item.placeId}`} className="shrink-0 text-xs underline underline-offset-2 hover:text-ink">
                景點卡
              </Link>
            )}
          </p>
        )}
        {choices.length > 1 && (
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted">{choices.length === 2 ? "二擇一" : `${choices.length} 選 1`}</span>
            {choices.map((name) => (
              <span key={name} className="rounded-full bg-season-bg px-2.5 py-0.5 text-season-deep">
                {name}
              </span>
            ))}
          </p>
        )}
        {item.description && <p className="mt-1 text-sm whitespace-pre-line text-ink/80">{item.description}</p>}
        {arrival && (
          <p className="mt-1.5 flex items-start gap-1 text-xs text-muted">
            <TrainIcon size={14} className="mt-px shrink-0" />
            <span>{arrival}</span>
          </p>
        )}
        {asking && <AiConsult tripId={ctx.tripId} itemId={item.id} title={item.title} onClose={() => setAsking(false)} />}
      </div>
      {ctx.canEdit && (
        <div className="flex shrink-0 flex-col items-end justify-between gap-2">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            className="cursor-grab touch-none rounded-lg p-1 text-muted hover:bg-season-soft"
            aria-label={`拖曳調整「${item.title}」的順序`}
          >
            <GripIcon size={16} />
          </button>
          <span className="flex gap-2 text-xs">
            {ctx.canUseAi && !asking && (
              <button
                type="button"
                onClick={() => setAsking(true)}
                className="text-season-deep underline underline-offset-2 hover:text-ink"
                aria-label={`問 AI 怎麼調整「${item.title}」`}
              >
                問 AI
              </button>
            )}
            <button type="button" onClick={() => setEditing(true)} className="text-muted underline underline-offset-2 hover:text-ink" aria-label={`編輯「${item.title}」`}>
              編輯
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`刪除「${item.title}」？`)) ctx.act(() => removeItemAction(ctx.tripId, item.id));
              }}
              className="text-muted underline underline-offset-2 hover:text-danger"
              aria-label={`刪除「${item.title}」`}
            >
              刪除
            </button>
          </span>
        </div>
      )}
    </li>
  );
}

/**
 * 地點的 Google 地圖連結：已驗證的以識別碼組成，未驗證的以名稱搜尋。
 * 連結不保存，每次顯示時組成（地圖服務條款）。
 */

// ---------- 未排入暫存區 ----------

function UnscheduledTray({ items, day, ctx }: { items: DayItem[]; day: NavDay; ctx: Ctx }) {
  const primary = day.variants.find((v) => v.isPrimary)!;
  const [adding, setAdding] = useState(false);
  return (
    <aside className="flex flex-col gap-3 lg:col-start-2 xl:col-start-auto xl:sticky xl:top-20 xl:self-start" aria-label="未排入">
      <div className="rounded-3xl border border-line bg-card p-5 shadow-soft">
        <h3 className="font-semibold">未排入</h3>
        <p className="mb-3 text-xs text-muted">晚數調整被擠掉的項目、還沒決定哪天去的地方，都先放這裡。</p>
        {items.length === 0 ? (
          <p className="text-sm text-muted">目前是空的。</p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="unscheduled">
            {[...items]
              .sort((a, b) => a.order - b.order)
              .map((item) => (
                <UnscheduledItem key={item.id} item={item} date={day.date} primaryId={primary.id} ctx={ctx} />
              ))}
          </ul>
        )}
        {ctx.canEdit &&
          (adding ? (
            <div className="mt-3">
              <ItemForm
                initial={{}}
                lines={ctx.lines}
                submitLabel="加入暫存區"
                onCancel={() => setAdding(false)}
                onSubmit={(fields: ItemFields) => {
                  ctx.act(() => addItemAction(ctx.tripId, null, fields));
                  setAdding(false);
                }}
              />
            </div>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="mt-3 flex items-center gap-1 text-sm text-muted hover:text-ink">
              <PlusIcon size={14} /> 先記下一個想去的地方
            </button>
          ))}
      </div>
    </aside>
  );
}

function UnscheduledItem({ item, date, primaryId, ctx }: { item: DayItem; date: string; primaryId: string; ctx: Ctx }) {
  const [asking, setAsking] = useState(false);
  const meta = KIND_META[item.kind];
  return (
    <li className="rounded-2xl bg-paper p-2.5">
      <div className="flex items-center gap-2">
        <meta.Icon size={16} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate text-sm" title={item.description ?? undefined}>
          {item.title}
        </span>
        {ctx.canUseAi && !asking && (
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="shrink-0 text-xs text-muted underline underline-offset-2 hover:text-ink"
            aria-label={`問 AI 怎麼安排「${item.title}」`}
          >
            問 AI
          </button>
        )}
        {ctx.canEdit && (
          <button
            type="button"
            onClick={() => ctx.act(() => moveItemAction(ctx.tripId, item.id, primaryId))}
            className="shrink-0 rounded-full bg-card px-2.5 py-1 text-xs text-season-deep"
          >
            排入 {shortDate(date)}
          </button>
        )}
      </div>
      {asking && <AiConsult tripId={ctx.tripId} itemId={item.id} title={item.title} onClose={() => setAsking(false)} />}
    </li>
  );
}
