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
import { useOptimistic, useState, useTransition } from "react";

import type { TripPage } from "@/trip/read";

import {
  type ActionResult,
  addSegmentAction,
  moveSegmentAction,
  removeSegmentAction,
  setNightsAction,
  transferNightsAction,
} from "../actions";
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
  canEdit,
  segments,
}: {
  tripId: string;
  startDate: string;
  canEdit: boolean;
  segments: Segment[];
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
    <section className="flex flex-col gap-4" aria-label="城市段">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-neutral-600 dark:text-neutral-300" data-testid="trip-summary">
          {shortDate(startDate)} 出發・共 {totalNights} 晚・{dates.length > 0 && shortDate(dates[dates.length - 1].checkOut)} 回程
        </p>
        <span className="shrink-0 text-xs text-neutral-500" aria-live="polite" data-testid="save-status">
          {saving ? "儲存中…" : ""}
        </span>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={optimistic.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-3">
            {optimistic.map((segment, index) => (
              <SegmentCard
                key={segment.id}
                segment={segment}
                index={index}
                checkIn={dates[index].checkIn}
                checkOut={dates[index].checkOut}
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

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      )}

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
    </section>
  );
}

function SegmentCard({
  segment,
  index,
  checkIn,
  checkOut,
  canEdit,
  canRemove,
  onNights,
  onRemove,
}: {
  segment: Segment;
  index: number;
  checkIn: string;
  checkOut: string;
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

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-xl border border-neutral-200 bg-[var(--background)] p-4 dark:border-neutral-800 ${isDragging ? "relative z-10 shadow-lg" : ""}`}
      data-testid="segment"
    >
      {arrival && index > 0 && <p className="mb-2 text-xs text-neutral-500">↓ {arrival}</p>}
      <div className="flex items-start gap-3">
        {canEdit && (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            className="mt-1 cursor-grab touch-none px-1 text-neutral-400"
            aria-label={`拖曳調整「${segment.city.name}」的順序`}
          >
            ⋮⋮
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <h3 className="truncate text-lg font-semibold" data-testid="segment-city">
              {segment.city.name}
            </h3>
            {segment.city.localName && segment.city.localName !== segment.city.name && (
              <span className="truncate text-sm text-neutral-500">{segment.city.localName}</span>
            )}
          </div>
          <p className="text-sm text-neutral-600 dark:text-neutral-300" data-testid="segment-dates">
            {shortDate(checkIn)} – {shortDate(checkOut)}
          </p>
          {hasSuggestion && (
            <p className="mt-1 text-xs text-neutral-500">
              建議 {segment.suggestedNightsMin ?? "?"}–{segment.suggestedNightsMax ?? "?"} 晚
              {segment.suggestionReason && `：${segment.suggestionReason}`}
            </p>
          )}
          {segment.note && <p className="mt-1 text-xs text-neutral-500">{segment.note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canEdit && (
            <button
              type="button"
              onClick={() => onNights(segment.nights - 1)}
              disabled={segment.nights <= 1}
              className="h-9 w-9 rounded-full border border-neutral-300 disabled:opacity-30 dark:border-neutral-700"
              aria-label={`「${segment.city.name}」少一晚`}
            >
              −
            </button>
          )}
          <span className="w-12 text-center" data-testid="segment-nights">
            {segment.nights} 晚
          </span>
          {canEdit && (
            <button
              type="button"
              onClick={() => onNights(segment.nights + 1)}
              className="h-9 w-9 rounded-full border border-neutral-300 dark:border-neutral-700"
              aria-label={`「${segment.city.name}」多一晚`}
            >
              ＋
            </button>
          )}
        </div>
      </div>
      {canEdit && canRemove && (
        <button type="button" onClick={onRemove} className="mt-2 text-xs text-red-700 underline dark:text-red-400">
          移除這個城市
        </button>
      )}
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
  const select = "min-w-0 rounded-lg border border-neutral-300 px-2 py-2 dark:border-neutral-700 dark:bg-neutral-900";
  // 城市被移除後，選單可能指向已不存在的城市段。
  const fromId = segments.some((s) => s.id === from) ? from : segments[0].id;
  const toId = segments.some((s) => s.id === to) ? to : segments[segments.length - 1].id;

  return (
    <form
      className="flex flex-col gap-2 rounded-xl bg-neutral-50 p-4 dark:bg-neutral-900"
      onSubmit={(event) => {
        event.preventDefault();
        onTransfer({ fromSegmentId: fromId, toSegmentId: toId, nights });
      }}
    >
      <h3 className="text-sm font-semibold">總天數不變，調配城市晚數</h3>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>從</span>
        <select className={select} value={fromId} onChange={(e) => setFrom(e.target.value)} aria-label="調出晚數的城市">
          {segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.city.name}
            </option>
          ))}
        </select>
        <span>調</span>
        <input
          type="number"
          min={1}
          value={nights}
          onChange={(e) => setNights(Number(e.target.value))}
          className="w-16 rounded-lg border border-neutral-300 px-2 py-2 dark:border-neutral-700 dark:bg-neutral-900"
          aria-label="調配晚數"
        />
        <span>晚給</span>
        <select className={select} value={toId} onChange={(e) => setTo(e.target.value)} aria-label="增加晚數的城市">
          {segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.city.name}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded-lg bg-neutral-900 px-3 py-2 text-white dark:bg-white dark:text-neutral-900">
          調配
        </button>
      </div>
    </form>
  );
}

function AddSegmentForm({ tripId, onError }: { tripId: string; onError: (message: string | null) => void }) {
  const [city, setCity] = useState("");
  const [nights, setNights] = useState(2);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex items-end gap-2"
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
      <label className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-xs text-neutral-500">在最後加一個城市</span>
        <input
          value={city}
          onChange={(e) => setCity(e.target.value)}
          required
          aria-label="新城市名稱"
          className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
        />
      </label>
      <input
        type="number"
        min={1}
        value={nights}
        onChange={(e) => setNights(Number(e.target.value))}
        aria-label="新城市晚數"
        className="w-16 rounded-lg border border-neutral-300 px-2 py-2 dark:border-neutral-700 dark:bg-neutral-900"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-neutral-700"
      >
        加入
      </button>
    </form>
  );
}
