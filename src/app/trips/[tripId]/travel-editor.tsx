"use client";

import { useState, useTransition } from "react";

import { airportLabel } from "@/places/airports";

import { AirportSelect, OffsetSelect } from "../../_ui/airport-select";
import { updateTravelAction } from "../actions";
import { shortDate } from "../format";

type Travel = {
  originAirport: string | null;
  arriveOffsetDays: number;
  homeOffsetDays: number;
  outboundNote: string | null;
  returnNote: string | null;
};

// 往返資訊：出發地機場、去程與回程各需幾天（長途航班常跨日）。離家日固定，第一晚依抵達所需天數移動。
export function TravelEditor({
  tripId,
  travel,
  dates,
  canEdit,
}: {
  tripId: string;
  travel: Travel;
  dates: { departDate: string; arriveDate: string; returnDate: string; homeDate: string };
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(travel);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft" aria-label="往返">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">往返</h3>
        {canEdit && !editing && (
          <button type="button" className="text-sm text-muted underline underline-offset-4 hover:text-ink" onClick={() => setEditing(true)}>
            修改
          </button>
        )}
      </div>
      <ol className="grid grid-cols-2 gap-2 text-sm" data-testid="trip-travel">
        <li className="rounded-2xl bg-paper px-3 py-2">
          <span className="block text-xs text-muted">從{travel.originAirport ? airportLabel(travel.originAirport) : "出發地"}出發</span>
          {shortDate(dates.departDate)}
        </li>
        <li className="rounded-2xl bg-paper px-3 py-2">
          <span className="block text-xs text-muted">抵達</span>
          {shortDate(dates.arriveDate)}
        </li>
        <li className="rounded-2xl bg-paper px-3 py-2">
          <span className="block text-xs text-muted">搭回程</span>
          {shortDate(dates.returnDate)}
        </li>
        <li className="rounded-2xl bg-paper px-3 py-2">
          <span className="block text-xs text-muted">回到家</span>
          {shortDate(dates.homeDate)}
        </li>
      </ol>
      {(travel.outboundNote || travel.returnNote) && !editing && (
        <ul className="flex flex-col gap-1 text-xs text-muted">
          {travel.outboundNote && <li>去程：{travel.outboundNote}</li>}
          {travel.returnNote && <li>回程：{travel.returnNote}</li>}
        </ul>
      )}
      {editing && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const result = await updateTravelAction(tripId, draft);
              setMessage(result.error ?? result.message ?? null);
              if (!result.error) setEditing(false);
            });
          }}
        >
          <AirportSelect value={draft.originAirport ?? "TPE"} onChange={(code) => setDraft({ ...draft, originAirport: code })} />
          <div className="grid grid-cols-2 gap-3">
            <OffsetSelect value={draft.arriveOffsetDays} onChange={(days) => setDraft({ ...draft, arriveOffsetDays: days })} label="抵達目的地" />
            <OffsetSelect value={draft.homeOffsetDays} onChange={(days) => setDraft({ ...draft, homeOffsetDays: days })} label="回程回到家" />
          </div>
          <input
            className="field text-sm"
            value={draft.outboundNote ?? ""}
            onChange={(e) => setDraft({ ...draft, outboundNote: e.target.value })}
            placeholder="去程備註，例如：經伊斯坦堡轉機，約 17 小時"
            aria-label="去程備註"
          />
          <input
            className="field text-sm"
            value={draft.returnNote ?? ""}
            onChange={(e) => setDraft({ ...draft, returnNote: e.target.value })}
            placeholder="回程備註"
            aria-label="回程備註"
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost text-sm" onClick={() => setEditing(false)}>
              取消
            </button>
            <button type="submit" disabled={pending} className="btn-primary text-sm">
              {pending ? "儲存中…" : "儲存"}
            </button>
          </div>
        </form>
      )}
      {message && (
        <p className="text-xs text-muted" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
