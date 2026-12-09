"use client";

import { useState } from "react";

import type { Arrival, ItemTime } from "@/db/json-types";
import { transitModes } from "@/db/json-types";

import { AutoGrowTextarea } from "../../../_ui/auto-grow-textarea";
import { PlusIcon } from "../../../_ui/icons";
import { TRANSIT_MODE_LABELS } from "../../format";
import type { ItemFields } from "./actions";
import { ITEM_KINDS, type ItemKind, KIND_META } from "./kinds";

// 新增與編輯項目共用的表單。時間可選「時段」或「鐘點」；沒把握時用時段。

const SLOTS = [
  ["morning", "上午"],
  ["noon", "中午"],
  ["afternoon", "下午"],
  ["evening", "傍晚"],
  ["night", "晚上"],
  ["all_day", "全天"],
  ["breakfast", "早餐"],
  ["lunch", "午餐"],
  ["dinner", "晚餐"],
] as const;

type Slot = (typeof SLOTS)[number][0];
type Leg = Arrival["legs"][number];

export type MoveTarget = { value: string; label: string };

export function ItemForm({
  initial,
  lines,
  moveTargets,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: Partial<ItemFields> & { kind?: ItemKind; placeName?: string };
  lines: Record<string, { id: string; name: string }>;
  /** 編輯時可把項目移到其他天或未排入；新增時不提供。 */
  moveTargets?: { current: string; options: MoveTarget[] };
  submitLabel: string;
  onSubmit: (fields: ItemFields, moveTo: string | null) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial.title ?? "");
  const [kind, setKind] = useState<ItemKind>(initial.kind ?? "sight");
  const [timeMode, setTimeMode] = useState<"slot" | "clock" | "none">(initial.time ? initial.time.type : "none");
  const [slot, setSlot] = useState<Slot>(initial.time?.type === "slot" ? initial.time.slot : "morning");
  const [start, setStart] = useState(initial.time?.type === "clock" ? initial.time.start : "");
  const [end, setEnd] = useState(initial.time?.type === "clock" ? (initial.time.end ?? "") : "");
  const [description, setDescription] = useState(initial.description ?? "");
  const [isKey, setIsKey] = useState(initial.isKey ?? false);
  const [legs, setLegs] = useState<Leg[]>(initial.arrival?.legs ?? []);
  const [arrivalNote, setArrivalNote] = useState(initial.arrival?.note ?? "");
  const [moveTo, setMoveTo] = useState(moveTargets?.current ?? "");
  const [place, setPlace] = useState(initial.placeName ?? "");
  const lineList = Object.values(lines);

  const updateLeg = (index: number, patch: Partial<Leg>) =>
    setLegs((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const buildTime = (): ItemTime | null => {
    if (timeMode === "slot") return { type: "slot", slot };
    if (timeMode === "clock" && start) return end ? { type: "clock", start, end } : { type: "clock", start };
    return null;
  };
  const buildArrival = (): Arrival | null => {
    const cleaned = legs.map((leg) => ({
      mode: leg.mode,
      ...(leg.lineId ? { lineId: leg.lineId } : {}),
      ...(leg.fromStation?.trim() ? { fromStation: leg.fromStation.trim() } : {}),
      ...(leg.toStation?.trim() ? { toStation: leg.toStation.trim() } : {}),
    }));
    if (cleaned.length === 0) return null;
    return { legs: cleaned, ...(arrivalNote.trim() ? { note: arrivalNote.trim() } : {}) };
  };

  return (
    <form
      className="flex flex-col gap-4 rounded-2xl bg-paper p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const placeChanged = place.trim() !== (initial.placeName ?? "").trim();
        onSubmit(
          {
            kind,
            title: title.trim(),
            description: description.trim() || null,
            time: buildTime(),
            isKey,
            arrival: buildArrival(),
            // 地點欄位沒改就不送，避免重新查詢。
            ...(placeChanged ? { place: place.trim() || null } : {}),
          },
          moveTargets && moveTo !== moveTargets.current ? moveTo : null,
        );
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">名稱</span>
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} required aria-label="項目名稱" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">類型</span>
          <select className="field" value={kind} onChange={(e) => setKind(e.target.value as ItemKind)} aria-label="項目類型">
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_META[k].label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-muted">時間（沒把握就用時段）</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="時間方式">
          {(
            [
              ["slot", "時段"],
              ["clock", "鐘點"],
              ["none", "未定"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={timeMode === value}
              onClick={() => setTimeMode(value)}
              className={`rounded-full px-3 py-1 text-sm ${timeMode === value ? "bg-brand text-brand-ink" : "border border-line bg-card"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {timeMode === "slot" && (
          <select className="field" value={slot} onChange={(e) => setSlot(e.target.value as Slot)} aria-label="時段">
            {SLOTS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
        {timeMode === "clock" && (
          <div className="flex items-center gap-2">
            <input className="field" type="time" value={start} onChange={(e) => setStart(e.target.value)} required aria-label="開始時間" />
            <span className="text-muted">–</span>
            <input className="field" type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="結束時間" />
          </div>
        )}
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">地點（名稱或 Google 地圖連結，會自動查詢驗證）</span>
        <input
          className="field"
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          placeholder="例如：嚴島神社，或貼上地圖分享連結"
          aria-label="地點"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">說明</span>
        <textarea
          className="field min-h-20"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-label="項目說明"
        />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-muted">如何抵達</legend>
        {legs.map((leg, index) => (
          <div key={index} className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-card p-2 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <select
              className="field"
              value={leg.mode}
              onChange={(e) => updateLeg(index, { mode: e.target.value as Leg["mode"] })}
              aria-label={`第 ${index + 1} 段交通方式`}
            >
              {transitModes.map((mode) => (
                <option key={mode} value={mode}>
                  {TRANSIT_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
            {lineList.length > 0 ? (
              <select
                className="field"
                value={leg.lineId ?? ""}
                onChange={(e) => updateLeg(index, { lineId: e.target.value || undefined })}
                aria-label={`第 ${index + 1} 段路線`}
              >
                <option value="">（不指定路線）</option>
                {lineList.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="field"
                value={leg.fromStation ?? ""}
                onChange={(e) => updateLeg(index, { fromStation: e.target.value })}
                placeholder="從哪裡"
                aria-label={`第 ${index + 1} 段出發站`}
              />
            )}
            <input
              className="field"
              value={leg.toStation ?? ""}
              onChange={(e) => updateLeg(index, { toStation: e.target.value })}
              placeholder="到哪一站"
              aria-label={`第 ${index + 1} 段到達站`}
            />
            <button
              type="button"
              onClick={() => setLegs((rows) => rows.filter((_, i) => i !== index))}
              className="text-sm text-muted hover:text-danger"
            >
              移除
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-start gap-2">
          <button
            type="button"
            onClick={() => setLegs((rows) => [...rows, { mode: "walk" }])}
            className="btn-ghost flex items-center gap-1 text-sm"
          >
            <PlusIcon size={14} /> 加一段交通
          </button>
          {legs.length > 0 && (
            // 字多時換行並把格子撐高，整段備註都看得到。
            <AutoGrowTextarea
              className="field min-w-0 flex-1 basis-48"
              value={arrivalNote}
              onValueChange={setArrivalNote}
              placeholder="交通備註，例如「4 號出口步行 3 分鐘」"
              aria-label="交通備註"
            />
          )}
        </div>
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={isKey} onChange={(e) => setIsKey(e.target.checked)} />
        當日重點
      </label>

      {moveTargets && (
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">排在哪一天</span>
          <select className="field" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="排在哪一天">
            {moveTargets.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-ghost text-sm">
          取消
        </button>
        <button type="submit" className="btn-primary text-sm">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
