"use client";

import {
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  pointerWithin,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";

import type { ItemTime } from "@/db/json-types";
import type { AcceptOutcome } from "@/proposals/engine";
import type { DayItem, TripDays } from "@/trip/read";
import { todayIn } from "@/trip/today";
import { inForecastWindow } from "@/weather/window";

import type { ArrangementView } from "../../../_ui/arrangements-panel";
import { BusyOverlay } from "../../../_ui/busy-overlay";
import { CITY_JUMP_MIN_DAYS, CityJump, cityStops, stopKeyAt } from "../../../_ui/city-jump";
import { CloudIcon, GripIcon, PinIcon, PlusIcon, SparkleIcon, StarIcon, TicketIcon, TrainIcon } from "../../../_ui/icons";
import { LinkedText } from "../../../_ui/linked-text";
import { seasonClass, seasonName, seasonOf } from "../../../_ui/season";
import type { ActionResult } from "../../action-utils";
import { addPlaceWithAiAction, addVariantWithAiAction } from "../../ai-actions";
import { describeArrival, mapsLink, shortDate, zonedDateTime } from "../../format";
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
import { ArrangementsDialog } from "./arrangements-dialog";
import { clearHighlight, type Highlight, saveHighlight, useHighlight } from "../highlight";
import { ItemForm, type MoveTarget } from "./item-form";
import { KIND_META } from "./kinds";
import { PlaceCardDialog } from "./place-card-dialog";
import { refreshWeatherAction } from "./weather-actions";
import type { TripRecord } from "@/trip/read";

import { StatusBadge } from "../view/item-records";
import { groupByPeriod, PERIOD_LABELS, PERIOD_SLOT, type Period, periodOf, periods, timeLabel } from "./periods";

type Segment = TripDays["segments"][number];
type Day = Segment["days"][number];
type Variant = Day["variants"][number];
type Ctx = {
  tripId: string;
  /** 行程的時區，時間點依它顯示。 */
  timezone: string;
  canEdit: boolean;
  canUseAi: boolean;
  places: TripDays["places"];
  lines: TripDays["lines"];
  moveOptions: MoveTarget[];
  /** 送出修改；帶 `busy` 時等待期間蓋上整頁遮罩並顯示這段說明（例如刪除）。 */
  act: (request: () => Promise<ActionResult>, options?: { busy?: string }) => void;
  /** 採用 AI 提案後的標示。 */
  highlight: Highlight | null;
  /** 在這一頁採用了提案：記下標示、跳到第一個有變動的日子。 */
  onAccepted: (outcome: AcceptOutcome | undefined, message?: string) => void;
  openPlaceCard: (placeId: string) => void;
  recordsOf: Map<string, TripRecord[]>;
  showError: (message: string) => void;
};

const UNSCHEDULED = "unscheduled";
const CARD_KINDS = new Set(["sight", "activity", "meal", "shopping"]);

type Arrangements = { list: ArrangementView[]; conflicts: string[]; pending: number };

export function DaysView({
  data,
  initialDate,
  arrangements,
  records = [],
}: {
  data: TripDays;
  initialDate?: string;
  arrangements?: Arrangements | null;
  /** 旅途記錄（里程碑三 T26），每日畫面只顯示，打卡在閱覽頁。 */
  records?: TripRecord[];
}) {
  const recordsOf = useMemo(() => {
    const map = new Map<string, TripRecord[]>();
    for (const record of records) map.set(record.itemId, [...(map.get(record.itemId) ?? []), record]);
    return map;
  }, [records]);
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
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [placeCard, setPlaceCard] = useState<string | null>(null);
  const tripId = data.trip.id;
  const highlight = useHighlight(tripId);
  const closePlaceCard = useCallback(() => setPlaceCard(null), []);
  const [importOpen, setImportOpen] = useState(false);
  const [placed, setPlaced] = useState<string | null>(null);
  const closeImport = useCallback(() => {
    setImportOpen(false);
    setPlaced(null);
  }, []);

  /** 安排核對或修改後，跳到它放進的那一天（交通先看出發日，不在行程內再看抵達日）。 */
  const onArrangementChanged = (dates: (string | undefined)[]) => {
    const index = dates.map((date) => days.findIndex((d) => d.date === date)).find((i) => i >= 0);
    if (index === undefined) {
      setPlaced(null);
      return;
    }
    setSelectedId(days[index].id);
    setPlaced(`Day ${index + 1}・${shortDate(days[index].date)}`);
  };

  const onAccepted = (outcome: AcceptOutcome | undefined, message?: string) => {
    setError(null);
    setNotice(message ?? null);
    if (!outcome) return;
    saveHighlight(tripId, outcome);
    const target = outcome.firstDate ? days.find((d) => d.date === outcome.firstDate) : undefined;
    if (target) setSelectedId(target.id);
  };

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
    timezone: data.trip.timezone,
    canEdit: data.access.canEdit,
    canUseAi: data.access.canUseAi,
    places: data.places,
    lines: data.lines,
    recordsOf,
    moveOptions,
    act: (request, options) => {
      setError(null);
      setNotice(null);
      setBusyMessage(options?.busy ?? null);
      startTransition(async () => {
        const result = await request();
        if (result.error) setError(result.error);
        else if (result.message) setNotice(result.message);
      });
    },
    highlight,
    onAccepted,
    openPlaceCard: setPlaceCard,
    showError: (message) => {
      setNotice(null);
      setError(message);
    },
  };

  if (!day) return <p className="text-muted">這趟行程還沒有任何一天。</p>;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_300px] xl:gap-8">
      <DayNav days={days} selectedId={day.id} onSelect={setSelectedId} changedDayIds={highlight?.dayIds ?? []} />
      <section className={`${seasonClass(day.season)} flex min-w-0 flex-col gap-5`} aria-label="當日行程">
        <DayHeader day={day} index={selectedIndex} saving={saving} ctx={ctx} timezone={data.trip.timezone} />
        <BusyOverlay show={saving && busyMessage !== null} message={busyMessage ?? ""} hint="完成前請先不要離開這一頁" />
        {highlight && highlight.itemIds.length + highlight.dayIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-brand/60 bg-brand/5 p-3 text-sm" data-testid="highlight-bar">
            <SparkleIcon size={16} className="text-brand" />
            <span className="min-w-0 flex-1">
              AI 剛排進來或調整過的項目以虛線框與 <SparkleIcon size={12} className="inline text-brand" /> 標示，左側日期旁的點表示那天有變動。
            </span>
            <button type="button" className="text-xs text-muted underline underline-offset-2 hover:text-ink" onClick={() => clearHighlight(tripId)}>
              清除標示
            </button>
          </div>
        )}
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
        {(arrangements || data.access.canUseAi) && (
          // 匯入確認信與請 AI 排行程放在同一排；AI 面板展開時佔滿整行。
          <div className="flex flex-wrap items-center gap-2" data-testid="day-tools">
            {arrangements && (
              <button
                type="button"
                className="btn-ghost inline-flex items-center justify-center gap-1.5 text-sm"
                onClick={() => setImportOpen(true)}
                title="匯入確認信（已確定的安排）"
              >
                <TicketIcon size={15} />
                匯入確認信
                {arrangements.pending > 0 && (
                  <span className="rounded-full bg-brand px-2 py-0.5 text-xs text-brand-ink" aria-label={`${arrangements.pending} 筆待核對`}>
                    {arrangements.pending}
                  </span>
                )}
              </button>
            )}
            {data.access.canUseAi && (
              <AiDailyPanel
                key={`ai-${day.id}`}
                tripId={data.trip.id}
                dayId={day.id}
                segmentId={day.segment.id}
                city={day.segment.city.name}
                segmentDays={day.segment.days.length}
                onAccepted={onAccepted}
              />
            )}
          </div>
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
      {placeCard && <PlaceCardDialog tripId={tripId} placeId={placeCard} onClose={closePlaceCard} />}
      {importOpen && arrangements && (
        <ArrangementsDialog
          tripId={tripId}
          items={arrangements.list}
          conflicts={arrangements.conflicts}
          canEdit={data.access.canEdit}
          canImport={data.access.canUseAi}
          placed={placed}
          onChanged={onArrangementChanged}
          onClose={closeImport}
        />
      )}
    </div>
  );
}

// ---------- 日期導覽：手機為橫向捲動的日期籤，電腦為依城市分組的直列 ----------

type NavDay = Day & { segment: Segment; season: ReturnType<typeof seasonOf> };

function DayNav({
  days,
  selectedId,
  onSelect,
  changedDayIds,
}: {
  days: NavDay[];
  selectedId: string;
  onSelect: (id: string) => void;
  changedDayIds: string[];
}) {
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selectedId]);

  const stops = days.length >= CITY_JUMP_MIN_DAYS ? cityStops(days, (d) => d.segment.city.name, (d) => d.id) : [];
  const currentStop = stopKeyAt(
    stops,
    days.findIndex((d) => d.id === selectedId),
  );
  return (
    // 手機上捲動時日期列固定在頂端列下方；寬螢幕是左側直列，固定在頂端列下方。
    <nav
      aria-label="選擇日期"
      className="sticky top-14 z-20 -mx-4 min-w-0 bg-paper/95 px-4 py-2 backdrop-blur lg:top-20 lg:mx-0 lg:self-start lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none"
    >
      {/* 寬螢幕的日期列已依城市分段，城市快捷列只在手機顯示。 */}
      <CityJump stops={stops} currentKey={currentStop} onJump={onSelect} className="mb-2 lg:hidden" />
      {/* 手機上日期排成一列左右滑動，長行程只列目前城市的日子（不換行，省下直向空間 #100）；
          寬螢幕維持完整的直向列表。 */}
      <ol
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:max-h-[calc(100vh-6rem)] lg:flex-col lg:gap-1 lg:overflow-y-auto lg:px-0"
        data-testid="day-tabs"
      >
        {days.map((day, index) => {
          const selected = day.id === selectedId;
          const firstOfSegment = day.dayIndex === 0;
          const otherCity = stops.length > 0 && stopKeyAt(stops, index) !== currentStop;
          return (
            <li key={day.id} className={`${seasonClass(day.season)} shrink-0 ${otherCity ? "max-lg:hidden" : ""}`}>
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
                <span className="flex items-center gap-1 text-sm font-medium whitespace-nowrap">
                  {shortDate(day.date)}
                  {changedDayIds.includes(day.id) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-brand" title="AI 有變動" aria-label="AI 有變動" data-testid="day-changed" />
                  )}
                </span>
                {!stops.length && <span className="text-xs text-muted lg:hidden">{day.segment.city.name}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ---------- 當日標題與天氣 ----------

function DayHeader({
  day,
  index,
  saving,
  ctx,
  timezone,
}: {
  day: NavDay;
  index: number;
  saving: boolean;
  ctx: Ctx;
  timezone: string;
}) {
  const weather = day.weather;
  // 只有今天起七天內的日子有預報（行程的時區）。日期在瀏覽器才計算，避免與伺服器時間不一致。
  const [inForecast, setInForecast] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 今天的日期只有在瀏覽器才知道
    setInForecast(inForecastWindow(day.date, todayIn(timezone)));
  }, [day.date, timezone]);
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
            資料來源：{weather.provider}，取得於 {zonedDateTime(weather.fetchedAt, timezone)}（當地時間）
          </span>
        </div>
      )}
      {ctx.canEdit && inForecast && (
        <button
          type="button"
          className="self-start text-xs text-muted underline underline-offset-2 hover:text-ink"
          disabled={saving}
          onClick={() => ctx.act(() => refreshWeatherAction(ctx.tripId))}
        >
          {weather ? "更新天氣" : "取得天氣預報"}
        </button>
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
              {!v.isPrimary && ctx.highlight?.variantIds.includes(v.id) && <SparkleIcon size={12} className="ml-1 inline" />}
            </button>
          ))}
          {ctx.canEdit && !adding && (
            <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm text-muted hover:text-ink">
              <PlusIcon size={14} /> 新增備案
            </button>
          )}
        </div>
      )}
      {adding && (
        <AddVariantForm
          dayId={day.id}
          ctx={ctx}
          onDone={(variantId) => {
            setAdding(false);
            if (variantId) setSelectedId(variantId);
          }}
        />
      )}
      <VariantPanel key={variant.id} variant={variant} ctx={ctx} />
    </div>
  );
}

function AddVariantForm({ dayId, ctx, onDone }: { dayId: string; ctx: Ctx; onDone: (variantId?: string) => void }) {
  const [label, setLabel] = useState("備案");
  const [condition, setCondition] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [asking, startAsking] = useTransition();

  // 新增備案並請 AI 排內容：新備案是空的，排好直接採用並標示。
  const askAi = () => {
    if (!label.trim()) return;
    setError(null);
    startAsking(async () => {
      const result = await addVariantWithAiAction(ctx.tripId, dayId, { label, condition, summary }, "");
      if (result.error && !result.variantId) {
        setError(result.error);
        return;
      }
      if (result.error) ctx.showError(result.error);
      else ctx.onAccepted(result.outcome, result.message);
      onDone(result.variantId);
    });
  };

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
      <textarea
        className="field"
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        placeholder="說明（可只寫說明，不排項目；請 AI 排時也會參考）"
        aria-label="備案說明"
      />
      {ctx.canUseAi && <p className="text-xs text-muted">請 AI 排：依適用條件與這天的主行程排出替代安排，排好直接採用；每次都會花費 token。</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => onDone()} className="btn-ghost text-sm">
          取消
        </button>
        <button type="submit" className={ctx.canUseAi ? "btn-ghost text-sm" : "btn-primary text-sm"} disabled={asking}>
          {ctx.canUseAi ? "只新增，自己排" : "新增"}
        </button>
        {ctx.canUseAi && (
          <button type="button" className="btn-primary text-sm" disabled={asking || !label.trim()} onClick={askAi}>
            新增並請 AI 排
          </button>
        )}
      </div>
      <BusyOverlay show={asking} message={`AI 排「${label}」中，約需半分鐘…`} hint="完成前請先不要離開這一頁" />
    </form>
  );
}

function VariantPanel({ variant, ctx }: { variant: Variant; ctx: Ctx }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(variant.title ?? "");
  const [summary, setSummary] = useState(variant.summary ?? "");
  const groups = groupByPeriod(variant.items);
  // 新增項目的表單：從時段標題旁的按鈕打開時顯示在該時段內（#110），從下方「新增到」打開時顯示在下方。
  const [adding, setAdding] = useState<{ period: Period; inGroup: boolean } | null>(null);
  const addForm = (period: Period) => (
    <ItemForm
      initial={{ time: timeFor(period) }}
      lines={ctx.lines}
      submitLabel="新增"
      onCancel={() => setAdding(null)}
      onSubmit={(fields) => {
        ctx.act(() => addItemAction(ctx.tripId, variant.id, fields));
        setAdding(null);
      }}
    />
  );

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
            {variant.summary && <LinkedText text={variant.summary} className="block whitespace-pre-line text-ink/80" />}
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
                      ctx.act(() => removeVariantAction(ctx.tripId, variant.id), { busy: `刪除「${variant.label}」中…` });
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

      {groups.length === 0 && (!ctx.canEdit || !variant.isPrimary) && (
        <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">
          {variant.isPrimary ? "這一天還沒有安排。" : "這個備案只有說明，沒有排項目。"}
        </p>
      )}

      <OrderedItems
        variant={variant}
        ctx={ctx}
        addingTo={adding?.inGroup ? adding.period : null}
        onAdd={adding ? undefined : (period) => setAdding({ period, inGroup: true })}
        addForm={addForm}
      />

      {ctx.canEdit &&
        (adding ? (
          !adding.inGroup && addForm(adding.period)
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">新增到：</span>
            {(["morning", "noon", "afternoon", "evening", "night", "all_day"] as const).map((period) => (
              <button
                key={period}
                type="button"
                onClick={() => setAdding({ period, inGroup: false })}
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

// ---------- 依時段分組的項目；可拖曳排序，也可拖到別的時段 ----------

const ZONE = "period:";

/**
 * 先看指標落在哪個項目上；落在某個時段的標題或空白處時，找那個時段裡最近的項目，
 * 時段是空的才算放進時段本身。鍵盤操作沒有指標，找最近的項目。
 */
const collision: CollisionDetection = (args) => {
  const items = args.droppableContainers.filter((c) => !String(c.id).startsWith(ZONE));
  const zones = args.droppableContainers.filter((c) => String(c.id).startsWith(ZONE));
  const onItem = pointerWithin({ ...args, droppableContainers: items });
  if (onItem.length) return onItem;
  const [zone] = pointerWithin({ ...args, droppableContainers: zones });
  if (zone) {
    const period = String(zone.id).slice(ZONE.length);
    const inZone = items.filter((c) => c.data.current?.period === period);
    return inZone.length ? closestCenter({ ...args, droppableContainers: inZone }) : [zone];
  }
  return closestCenter({ ...args, droppableContainers: items });
};

/** 拖到某個時段時的新時間：未定時段為 null，其他為該時段。 */
const timeFor = (period: Period): ItemTime | null => (period === "anytime" ? null : { type: "slot", slot: PERIOD_SLOT[period] });

function OrderedItems({
  variant,
  ctx,
  addingTo,
  onAdd,
  addForm,
}: {
  variant: Variant;
  ctx: Ctx;
  /** 正在新增項目的時段，表單顯示在該時段內。 */
  addingTo: Period | null;
  /** 可新增時傳入；沒有表單打開時，時段標題旁顯示新增按鈕。 */
  onAdd?: (period: Period) => void;
  addForm: (period: Period) => React.ReactNode;
}) {
  // 拖曳後先在畫面上換好順序與時段，伺服器完成後以伺服器結果為準。
  const [items, reorder] = useOptimistic(variant.items, (_current, next: DayItem[]) => next);
  const [dragging, setDragging] = useState(false);
  const filled = groupByPeriod(items);
  // 可編輯時列出全天到晚上的每個時段（空的顯示成一條可以放的細列），拖曳時版面不會跳動。
  // 「未定時段」只在有項目或拖曳時出現，它在最下面，出現時不影響上面的位置。
  const groups = ctx.canEdit
    ? periods
        .filter((period) => period !== "anytime" || dragging || filled.some((g) => g.period === period))
        .map((period) => filled.find((g) => g.period === period) ?? { period, items: [] as DayItem[] })
    : filled;
  const ordered = groups.flatMap((g) => g.items.map((i) => i.id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(false);
    if (!over || active.id === over.id) return;
    const moved = items.find((i) => i.id === active.id);
    if (!moved) return;
    const overId = String(over.id);
    const overItem = items.find((i) => i.id === overId);
    const from = periodOf(moved.time);
    const to = overItem ? periodOf(overItem.time) : (overId.slice(ZONE.length) as Period);
    const changesPeriod = to !== from;
    if (changesPeriod && moved.bookingId) {
      ctx.showError(`「${moved.title}」是已確定的安排，時間不能改；只能在同一時段內調整順序。`);
      return;
    }

    // 目標時段裡的新順序（畫面上的順序）。
    const target = filled.find((g) => g.period === to)?.items.map((i) => i.id) ?? [];
    let list: string[];
    if (!changesPeriod && overItem) {
      list = arrayMove(target, target.indexOf(moved.id), target.indexOf(overItem.id));
    } else {
      list = target.filter((id) => id !== moved.id);
      list.splice(overItem ? list.indexOf(overItem.id) : list.length, 0, moved.id);
    }
    // 換算成整個版本（依 order 排序）中的位置。
    const full = [...items].sort((a, b) => a.order - b.order).filter((i) => i.id !== moved.id);
    const at = list.indexOf(moved.id);
    const next = list[at + 1];
    const prev = list[at - 1];
    const toIndex = next ? full.findIndex((i) => i.id === next) : prev ? full.findIndex((i) => i.id === prev) + 1 : full.length;
    const time = changesPeriod ? timeFor(to) : undefined;
    full.splice(toIndex, 0, time === undefined ? moved : { ...moved, time });
    const optimistic = full.map((item, order) => ({ ...item, order }));
    ctx.act(async () => {
      reorder(optimistic);
      const result = await moveItemAction(ctx.tripId, moved.id, variant.id, toIndex, time);
      if (!result.error && changesPeriod && moved.time?.type === "clock") {
        return { message: `已把「${moved.title}」移到${PERIOD_LABELS[to]}，原本的 ${moved.time.start} 已清除。` };
      }
      return result;
    });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={() => setDragging(true)}
      onDragCancel={() => setDragging(false)}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={ordered} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <PeriodGroup
              key={group.period}
              group={group}
              dragging={dragging}
              onAdd={ctx.canEdit && onAdd ? () => onAdd(group.period) : undefined}
              form={addingTo === group.period ? addForm(group.period) : null}
            >
              {group.items.map((item) => (
                <ItemCard key={item.id} item={item} variantId={variant.id} ctx={ctx} />
              ))}
            </PeriodGroup>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

/** 時段標題旁的新增按鈕（#110）：新增的項目預設排在這個時段。 */
function AddToPeriodButton({ period, onClick }: { period: Period; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex shrink-0 items-center gap-0.5 rounded-full border border-line bg-card px-2 py-0.5 text-xs font-normal text-season-deep hover:border-season-accent"
      aria-label={`新增項目到${PERIOD_LABELS[period]}`}
      data-testid="period-add"
    >
      <PlusIcon size={12} />
      新增
    </button>
  );
}

function PeriodGroup({
  group,
  dragging,
  onAdd,
  form,
  children,
}: {
  group: Group;
  dragging: boolean;
  /** 可新增時，時段標題旁顯示新增按鈕。 */
  onAdd?: () => void;
  /** 在這個時段新增項目的表單。 */
  form: React.ReactNode;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${ZONE}${group.period}` });
  const addButton = onAdd && !dragging && <AddToPeriodButton period={group.period} onClick={onAdd} />;
  if (group.items.length === 0) {
    return (
      <section ref={setNodeRef} aria-label={PERIOD_LABELS[group.period]} data-testid={`period-${group.period}`} className="flex flex-col gap-2">
        <div
          className={`flex items-center gap-2 rounded-2xl border border-dashed px-3 py-2 text-xs ${
            isOver ? "border-season-accent bg-season-bg text-season-deep" : "border-line text-muted"
          }`}
        >
          <span className="font-semibold text-season-deep">{PERIOD_LABELS[group.period]}</span>
          {addButton}
          <span data-testid="period-dropzone">{dragging ? `放到這裡改成${PERIOD_LABELS[group.period]}` : group.period === "all_day" ? "尚無全日行程" : "還沒有安排"}</span>
        </div>
        {form}
      </section>
    );
  }
  return (
    <section ref={setNodeRef} aria-label={PERIOD_LABELS[group.period]} data-testid={`period-${group.period}`} className="mt-2">
      <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold tracking-wide text-season-deep">
        <span className="h-px w-4 bg-season-accent" aria-hidden="true" />
        {PERIOD_LABELS[group.period]}
        {addButton}
      </h4>
      {form && <div className="mb-2.5">{form}</div>}
      <ol className={`flex flex-col gap-2.5 rounded-2xl ${dragging && isOver ? "bg-season-bg/60" : ""}`}>{children}</ol>
    </section>
  );
}

type Group = { period: Period; items: DayItem[] };

function ItemCard({ item, variantId, ctx }: { item: DayItem; variantId: string; ctx: Ctx }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !ctx.canEdit || editing,
    data: { period: periodOf(item.time) },
  });
  const meta = KIND_META[item.kind];
  const place = item.placeId ? ctx.places[item.placeId] : null;
  const choices = (item.choicePlaceIds ?? []).map((id) => ctx.places[id]?.name ?? "（未知地點）");
  const arrival = describeArrival(item.arrival, ctx.lines);
  const time = timeLabel(item.time, true);
  const changed = ctx.highlight?.itemIds.includes(item.id) ?? false;
  const itemRecords = ctx.recordsOf.get(item.id) ?? [];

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
        changed ? "border-2 border-dashed border-brand" : item.isKey ? "border-season-accent" : "border-line"
      } ${isDragging ? "z-10 ring-2 ring-season-accent" : ""}`}
      data-testid="item"
      data-changed={changed ? "true" : undefined}
    >
      {/* 左欄：類型圖示，下方直排「問 AI／編輯／刪除」，手機窄螢幕時不佔內文寬度。 */}
      <div className="flex w-10 shrink-0 flex-col items-center gap-2">
        <span
          className={`relative flex h-10 w-10 items-center justify-center rounded-full ${changed ? "bg-brand text-brand-ink" : "bg-season-soft text-season-deep"}`}
          title={changed ? `${meta.label}（AI 剛排進來或調整過）` : meta.label}
        >
          {changed ? <SparkleIcon size={18} /> : <meta.Icon size={18} />}
        </span>
        {ctx.canEdit && (
          <span className="flex flex-col items-center gap-1.5 text-xs whitespace-nowrap" data-testid="item-actions">
            {ctx.canUseAi && !asking && (
              <button
                type="button"
                onClick={() => setAsking(true)}
                className="py-0.5 text-season-deep underline underline-offset-2 hover:text-ink"
                aria-label={`問 AI 怎麼調整「${item.title}」`}
              >
                問 AI
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="py-0.5 text-muted underline underline-offset-2 hover:text-ink"
              aria-label={`編輯「${item.title}」`}
            >
              編輯
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`刪除「${item.title}」？`)) {
                  ctx.act(() => removeItemAction(ctx.tripId, item.id), { busy: `刪除「${item.title}」中…` });
                }
              }}
              className="py-0.5 text-muted underline underline-offset-2 hover:text-danger"
              aria-label={`刪除「${item.title}」`}
            >
              刪除
            </button>
          </span>
        )}
      </div>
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
          {changed && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-brand/10 px-1.5 text-xs text-brand" data-testid="item-changed">
              AI 新排
            </span>
          )}
          <StatusBadge records={itemRecords} />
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
            {CARD_KINDS.has(item.kind) && item.placeId && (
              <button
                type="button"
                onClick={() => ctx.openPlaceCard(item.placeId!)}
                className="shrink-0 text-xs underline underline-offset-2 hover:text-ink"
                aria-label={`看「${place.name}」的景點卡`}
              >
                景點卡
              </button>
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
        {item.description && <LinkedText text={item.description} className="mt-1 block text-sm whitespace-pre-line text-ink/80" />}
        {arrival && (
          <p className="mt-1.5 flex items-start gap-1 text-xs text-muted">
            <TrainIcon size={14} className="mt-px shrink-0" />
            <LinkedText text={arrival} />
          </p>
        )}
        {itemRecords.some((r) => r.note) && (
          <ul className="mt-1.5 flex flex-col gap-1 rounded-xl bg-paper px-2.5 py-1.5 text-sm" data-testid="day-records">
            {itemRecords
              .filter((r) => r.note)
              .map((r) => (
                <li key={r.id} className="whitespace-pre-line">
                  <span className="font-medium">{r.recorderName ?? "已離開的成員"}：</span>
                  {r.note}
                </li>
              ))}
          </ul>
        )}
        {asking && (
          <AiConsult tripId={ctx.tripId} timezone={ctx.timezone} itemId={item.id} title={item.title} onClose={() => setAsking(false)} onAccepted={ctx.onAccepted} />
        )}
      </div>
      {ctx.canEdit && (
        <div className="shrink-0">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            className="cursor-grab touch-none rounded-lg p-1 text-muted hover:bg-season-soft"
            aria-label={`拖曳調整「${item.title}」的順序或時段`}
          >
            <GripIcon size={16} />
          </button>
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
        {ctx.canEdit && ctx.canUseAi && <AiPlaceIntake ctx={ctx} />}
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

/** 貼上 Google 地圖連結（或名稱），由 AI 查資料寫成一項；可選擇直接排進最順路的日子與時段。 */
function AiPlaceIntake({ ctx }: { ctx: Ctx }) {
  const [input, setInput] = useState("");
  const [working, setWorking] = useState<"add" | "schedule" | null>(null);
  const submit = async (schedule: boolean) => {
    const value = input.trim();
    if (!value) return;
    setWorking(schedule ? "schedule" : "add");
    try {
      const result = await addPlaceWithAiAction(ctx.tripId, value, schedule);
      if (result.error) ctx.showError(result.error);
      else {
        setInput("");
        ctx.onAccepted(result.outcome, result.message);
      }
    } finally {
      setWorking(null);
    }
  };
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3" aria-label="貼上地圖連結由 AI 填寫">
      <p className="text-xs text-muted">貼上 Google 地圖的分享連結（或輸入名稱），AI 會查資料寫好名稱與說明，以連結上的那一家為準。</p>
      <input
        className="field text-sm"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="https://maps.app.goo.gl/…"
        aria-label="要加入的地圖連結或名稱"
        disabled={working !== null}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost text-sm" disabled={working !== null || !input.trim()} onClick={() => submit(false)}>
          AI 整理後加入
        </button>
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-1 text-sm"
          disabled={working !== null || !input.trim()}
          onClick={() => submit(true)}
        >
          <SparkleIcon size={14} /> 排入最佳時間
        </button>
      </div>
      <BusyOverlay
        show={working !== null}
        message={working === "schedule" ? "AI 查資料並找最順路的時段中，約需半分鐘…" : "AI 查資料中，約需半分鐘…"}
        hint="完成前請先不要離開這一頁"
      />
    </div>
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
      {asking && <AiConsult tripId={ctx.tripId} timezone={ctx.timezone} itemId={item.id} title={item.title} onClose={() => setAsking(false)} onAccepted={ctx.onAccepted} />}
    </li>
  );
}
