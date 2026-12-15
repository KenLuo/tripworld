"use client";

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type ReactNode, useOptimistic, useState, useTransition } from "react";

import type { TripPage } from "@/trip/read";

import {
  type ActionResult,
  addSegmentAction,
  moveSegmentAction,
  removeSegmentAction,
  setNightsAction,
  transferNightsAction,
} from "../actions";
import { ArrowDownIcon, GripIcon, MinusIcon, PlusIcon, SwapIcon } from "../../_ui/icons";
import { NumberField } from "../../_ui/number-field";
import { seasonClass, seasonName, seasonOf } from "../../_ui/season";
import { describeArrival, segmentDates, shortDate } from "../format";

type Segment = TripPage["segments"][number];

type Change =
  | { type: "nights"; id: string; nights: number }
  | { type: "move"; id: string; to: number }
  | { type: "transfer"; from: string; to: string; nights: number }
  | { type: "remove"; id: string };

// 先在畫面上套用變更，日期立即重算；伺服器完成後以伺服器的結果為準。
function apply(segments: Segment[], change: Change): Segment[] {
  switch (change.type) {
    case "nights":
      return segments.map((s) => (s.id === change.id ? { ...s, nights: change.nights } : s));
    case "move": {
      const from = segments.findIndex((s) => s.id === change.id);
      return arrayMove(segments, from, change.to);
    }
    case "transfer":
      return segments.map((s) =>
        s.id === change.from
          ? { ...s, nights: s.nights - change.nights }
          : s.id === change.to
            ? { ...s, nights: s.nights + change.nights }
            : s,
      );
    case "remove":
      return segments.filter((s) => s.id !== change.id);
  }
}

export function SegmentEditor({
  tripId,
  startDate,
  timezone,
  canEdit,
  segments,
  unscheduledCount,
  sidebar,
}: {
  tripId: string;
  startDate: string;
  timezone: string;
  canEdit: boolean;
  segments: Segment[];
  unscheduledCount: number;
  sidebar: ReactNode;
}) {
  const [optimistic, applyOptimistic] = useOptimistic(segments, apply);
  const [error, setError] = useState<string | null>(null);
  const [saving, startTransition] = useTransition();

  const change = (next: Change, request: () => Promise<ActionResult>) => {
    setError(null);
    startTransition(async () => {
      applyOptimistic(next);
      const result = await request();
      if (result.error) setError(result.error);
    });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const to = optimistic.findIndex((s) => s.id === over.id);
    const id = String(active.id);
    change({ type: "move", id, to }, () => moveSegmentAction(tripId, id, to));
  };

  const dates = segmentDates(startDate, optimistic.map((s) => s.nights));
  const totalNights = optimistic.reduce((sum, s) => sum + s.nights, 0);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="flex flex-col gap-4" aria-label="城市段">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-sm text-muted" data-testid="trip-summary">
            {shortDate(startDate)} 出發・共 {totalNights} 晚・
            {dates.length > 0 && shortDate(dates[dates.length - 1].checkOut)} 回程
          </p>
          <span className="shrink-0 text-xs text-muted" aria-live="polite" data-testid="save-status">
            {saving ? "儲存中…" : ""}
          </span>
        </div>

        {error && (
          <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
            {error}
          </p>
        )}
        {unscheduledCount > 0 && (
          <p className="rounded-2xl bg-card p-3 text-sm text-muted">
            有 {unscheduledCount} 個項目因晚數調整回到「未排入」，可在每日行程重新安排。
          </p>
        )}

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={optimistic.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <ol className="flex flex-col">
              {optimistic.map((segment, index) => (
                <SegmentCard
                  key={segment.id}
                  segment={segment}
                  index={index}
                  checkIn={dates[index].checkIn}
                  checkOut={dates[index].checkOut}
                  timezone={timezone}
                  canEdit={canEdit}
                  canRemove={optimistic.length > 1}
                  onNights={(nights) =>
                    change({ type: "nights", id: segment.id, nights }, () =>
                      setNightsAction(tripId, segment.id, nights),
                    )
                  }
                  onRemove={() => {
                    if (!window.confirm(`確定移除「${segment.city.name}」？這段每日的項目會回到未排入。`)) return;
                    change({ type: "remove", id: segment.id }, () => removeSegmentAction(tripId, segment.id));
                  }}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      </section>

      <aside className="flex flex-col gap-5 lg:sticky lg:top-[7.75rem] lg:self-start">
        {canEdit && optimistic.length > 1 && (
          <TransferForm
            segments={optimistic}
            onTransfer={(input) =>
              change({ type: "transfer", from: input.fromSegmentId, to: input.toSegmentId, nights: input.nights }, () =>
                transferNightsAction(tripId, input),
              )
            }
          />
        )}
        {canEdit && <AddSegmentForm tripId={tripId} onError={setError} />}
        {sidebar}
      </aside>
    </div>
  );
}

function SegmentCard({
  segment,
  index,
  checkIn,
  checkOut,
  timezone,
  canEdit,
  canRemove,
  onNights,
  onRemove,
}: {
  segment: Segment;
  index: number;
  checkIn: string;
  checkOut: string;
  timezone: string;
  canEdit: boolean;
  canRemove: boolean;
  onNights: (nights: number) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: segment.id,
    disabled: !canEdit,
  });
  const arrival = describeArrival(segment.arrival);
  const hasSuggestion = segment.suggestedNightsMin != null || segment.suggestedNightsMax != null;
  const season = seasonOf(checkIn, timezone);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${seasonClass(season)} ${isDragging ? "relative z-10" : ""}`}
      data-testid="segment"
    >
      {index > 0 && (
        <div className="flex items-center gap-2 py-2 pl-7 text-xs text-muted">
          <span className="h-6 border-l-2 border-dashed border-line" aria-hidden="true" />
          <ArrowDownIcon size={14} />
          <span className="truncate">{arrival ?? "移動方式未定"}</span>
        </div>
      )}
      <div
        className={`relative overflow-hidden rounded-3xl border border-line bg-card shadow-soft ${isDragging ? "ring-2 ring-season-accent" : ""}`}
      >
        <span className="absolute inset-y-0 left-0 w-1.5 bg-season-accent" aria-hidden="true" />
        <div className="flex flex-col gap-4 bg-[linear-gradient(90deg,var(--s-bg),transparent_70%)] p-5 pl-6 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            {canEdit && (
              <button
                type="button"
                ref={setActivatorNodeRef}
                {...attributes}
                {...listeners}
                className="mt-1 -ml-1 cursor-grab touch-none rounded-lg p-1 text-muted hover:bg-season-soft"
                aria-label={`拖曳調整「${segment.city.name}」的順序`}
              >
                <GripIcon size={18} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs tracking-wide text-season-deep">
                第 {index + 1} 站・{seasonName(season)}
              </p>
              <div className="flex items-baseline gap-2">
                <h3 className="truncate font-display text-2xl" data-testid="segment-city">
                  {segment.city.name}
                </h3>
                <CityOtherNames city={segment.city} />
              </div>
              <p className="text-sm text-ink/80" data-testid="segment-dates">
                {shortDate(checkIn)} – {shortDate(checkOut)}
              </p>
              {hasSuggestion && (
                <p className="mt-1 text-xs text-muted">
                  建議 {segment.suggestedNightsMin ?? "?"}–{segment.suggestedNightsMax ?? "?"} 晚
                  {segment.suggestionReason && `：${segment.suggestionReason}`}
                </p>
              )}
              {segment.note && <p className="mt-1 text-xs text-muted">{segment.note}</p>}
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
            <div className="flex items-center gap-1 rounded-full bg-season-soft p-1">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onNights(segment.nights - 1)}
                  disabled={segment.nights <= 1}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-season-deep disabled:opacity-30"
                  aria-label={`「${segment.city.name}」少一晚`}
                >
                  <MinusIcon size={16} />
                </button>
              )}
              <span className="w-14 text-center font-semibold text-season-deep" data-testid="segment-nights">
                {segment.nights} 晚
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onNights(segment.nights + 1)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-season-deep"
                  aria-label={`「${segment.city.name}」多一晚`}
                >
                  <PlusIcon size={16} />
                </button>
              )}
            </div>
            {canEdit && canRemove && (
              <button type="button" onClick={onRemove} className="text-xs text-muted underline underline-offset-2 hover:text-danger">
                移除這個城市
              </button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function TransferForm({
  segments,
  onTransfer,
}: {
  segments: Segment[];
  onTransfer: (input: { fromSegmentId: string; toSegmentId: string; nights: number }) => void;
}) {
  const [from, setFrom] = useState(segments[0].id);
  const [to, setTo] = useState(segments[1].id);
  const [nights, setNights] = useState(1);
  // 城市被移除後，選單可能指向已不存在的城市段。
  const fromId = segments.some((s) => s.id === from) ? from : segments[0].id;
  const toId = segments.some((s) => s.id === to) ? to : segments[segments.length - 1].id;

  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft"
      onSubmit={(event) => {
        event.preventDefault();
        onTransfer({ fromSegmentId: fromId, toSegmentId: toId, nights });
      }}
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <SwapIcon size={18} /> 總天數不變，調配城市晚數
      </h3>
      <p className="text-xs text-muted">機票日期已定時使用：一個城市少住，另一個多住，回程日不變。</p>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-sm">
        <span className="text-muted">從</span>
        <select className="field" value={fromId} onChange={(e) => setFrom(e.target.value)} aria-label="調出晚數的城市">
          {segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.city.name}（{s.nights} 晚）
            </option>
          ))}
        </select>
        <span className="text-muted">調</span>
        <span className="flex items-center gap-2">
          <NumberField
            min={1}
            value={nights}
            onValueChange={setNights}
            className="field !w-20"
            required
            aria-label="調配晚數"
          />
          <span className="text-muted">晚</span>
        </span>
        <span className="text-muted">給</span>
        <select className="field" value={toId} onChange={(e) => setTo(e.target.value)} aria-label="增加晚數的城市">
          {segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.city.name}（{s.nights} 晚）
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="btn-primary w-full">
        調配
      </button>
    </form>
  );
}

function AddSegmentForm({ tripId, onError }: { tripId: string; onError: (message: string | null) => void }) {
  const [city, setCity] = useState("");
  const [nights, setNights] = useState(2);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft"
      onSubmit={(event) => {
        event.preventDefault();
        onError(null);
        startTransition(async () => {
          const result = await addSegmentAction(tripId, { city, nights });
          if (result.error) onError(result.error);
          else setCity("");
        });
      }}
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <PlusIcon size={18} /> 在最後加一個城市
      </h3>
      <div className="flex gap-2">
        <input
          value={city}
          onChange={(e) => setCity(e.target.value)}
          required
          aria-label="新城市名稱"
          placeholder="城市名稱"
          className="field min-w-0 flex-1"
        />
        <NumberField
          min={1}
          value={nights}
          onValueChange={setNights}
          required
          aria-label="新城市晚數"
          className="field !w-16"
        />
      </div>
      <button type="submit" disabled={pending} className="btn-ghost text-sm disabled:opacity-50">
        加入
      </button>
    </form>
  );
}

/** 城市的當地文字與英文名稱（相同時只顯示一次，與中文相同時不顯示）。 */
function CityOtherNames({ city }: { city: { name: string; localName: string | null; englishName: string | null } }) {
  const names = [...new Set([city.localName, city.englishName].filter((n): n is string => !!n && n !== city.name))];
  if (names.length === 0) return null;
  return (
    <span className="truncate text-sm text-muted" data-testid="segment-city-names">
      {names.join("・")}
    </span>
  );
}
