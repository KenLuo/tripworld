"use client";

import { useState, useTransition } from "react";

import { CITY_SUGGESTIONS, guessTripTimezone } from "@/places/timezones";

import { AirportSelect, OffsetSelect } from "../../_ui/airport-select";
import { MinusIcon, PlusIcon } from "../../_ui/icons";
import { NumberField } from "../../_ui/number-field";
import { seasonClass, seasonName, seasonOf } from "../../_ui/season";
import { createTripAction } from "../actions";
import { segmentDates, shortDate } from "../format";

const FALLBACK_TIMEZONES = Intl.supportedValuesOf("timeZone");

export function NewTripForm({ wishes = [], defaultAirport }: { wishes?: { id: string; title: string }[]; defaultAirport: string }) {
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [origin, setOrigin] = useState(defaultAirport);
  const [arriveOffset, setArriveOffset] = useState(0);
  const [homeOffset, setHomeOffset] = useState(0);
  const [manualTimezone, setManualTimezone] = useState("");
  const [segments, setSegments] = useState([{ city: "", nights: 3 }]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const nights = segments.map((s) => Math.max(0, Number(s.nights) || 0));
  const total = nights.reduce((sum, n) => sum + n, 0);
  // 出發日期是離家日；第一晚是抵達日。
  const arriveDate = startDate ? shiftDate(startDate, arriveOffset) : "";
  const dates = arriveDate ? segmentDates(arriveDate, nights) : null;
  const homeDate = dates && dates.length ? shiftDate(dates[dates.length - 1].checkOut, homeOffset) : "";
  const detected = guessTripTimezone(segments.map((s) => s.city));
  const hasCity = segments.some((s) => s.city.trim());
  const timezone = detected?.timezone ?? (manualTimezone || null);
  const update = (index: number, patch: Partial<(typeof segments)[number]>) =>
    setSegments((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <form
      className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await createTripAction({
            title,
            startDate,
            travel: { originAirport: origin, arriveOffsetDays: arriveOffset, homeOffsetDays: homeOffset },
            timezone: detected ? undefined : manualTimezone,
            segments,
            wishIds: wishes.map((w) => w.id),
          });
          if (result?.error) setError(result.error);
        });
      }}
    >
      <div className="flex flex-col gap-6 rounded-3xl border border-line bg-card p-5 shadow-soft sm:p-8">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1fr)_200px]">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted">行程名稱</span>
            <input className="field text-lg" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="葡萄牙慢旅" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted">出發日期</span>
            <input className="field" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_120px_120px]">
          <AirportSelect value={origin} onChange={setOrigin} />
          <OffsetSelect value={arriveOffset} onChange={setArriveOffset} label="抵達目的地" />
          <OffsetSelect value={homeOffset} onChange={setHomeOffset} label="回程回到家" />
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm text-muted">城市與晚數（依旅行順序）</legend>
          {segments.map((segment, index) => (
            <div key={index} className="flex items-end gap-2 sm:gap-3">
              <span className="mb-3 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-paper text-xs text-muted">
                {index + 1}
              </span>
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-xs text-muted">
                  城市{dates && segment.nights > 0 && `・${shortDate(dates[index].checkIn)} 起`}
                </span>
                <input
                  className="field"
                  list="city-suggestions"
                  value={segment.city}
                  onChange={(e) => update(index, { city: e.target.value })}
                  required
                  aria-label={`第 ${index + 1} 個城市`}
                  placeholder={index === 0 ? "里斯本" : "波多"}
                />
              </label>
              <label className="flex w-20 flex-col gap-1 sm:w-24">
                <span className="text-xs text-muted">晚數</span>
                <NumberField
                  className="field"
                  min={1}
                  inputMode="numeric"
                  value={segment.nights}
                  onValueChange={(value) => update(index, { nights: value })}
                  required
                  aria-label={`第 ${index + 1} 個城市的晚數`}
                />
              </label>
              {segments.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSegments((rows) => rows.filter((_, i) => i !== index))}
                  className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-danger"
                  aria-label={`移除第 ${index + 1} 個城市`}
                >
                  <MinusIcon size={16} />
                </button>
              )}
            </div>
          ))}
          <datalist id="city-suggestions">
            {CITY_SUGGESTIONS.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
          <button
            type="button"
            onClick={() => setSegments((rows) => [...rows, { city: "", nights: 2 }])}
            className="btn-ghost flex items-center gap-1.5 self-start text-sm"
          >
            <PlusIcon size={16} /> 加一個城市
          </button>
        </fieldset>

        <div className="text-sm text-muted" data-testid="timezone">
          {detected ? (
            <>時區：{detected.timezone}（依「{detected.fromCity}」自動判斷）</>
          ) : hasCity ? (
            <label className="flex flex-col gap-1.5">
              <span>對照表認不出這些城市；建立時會改用地圖服務判斷，也可以先自己選</span>
              <select className="field" value={manualTimezone} onChange={(e) => setManualTimezone(e.target.value)}>
                <option value="">由地圖服務判斷</option>
                {FALLBACK_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>輸入城市後會自動判斷時區</>
          )}
        </div>

        {wishes.length > 0 && (
          <div className="rounded-2xl bg-paper p-4 text-sm" data-testid="chosen-wishes">
            <p className="mb-2 text-muted">從願望清單帶入 {wishes.length} 個地方，建立後放在「未排入」，再慢慢排進每一天：</p>
            <ul className="flex flex-wrap gap-1.5">
              {wishes.map((w) => (
                <li key={w.id} className="rounded-full bg-card px-3 py-1">
                  {w.title}
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className="btn-primary py-3 text-base">
          {pending ? "建立中…" : "建立行程"}
        </button>
      </div>

      <aside className="flex flex-col gap-3 lg:sticky lg:top-20 lg:self-start" aria-label="預覽">
        <p className="text-sm text-muted">預覽</p>
        <div className="rounded-3xl border border-line bg-card p-5 shadow-soft">
          <p className="font-display text-xl">{title || "未命名的行程"}</p>
          <p className="text-sm text-muted" data-testid="preview-summary">
            共 {total} 晚
            {dates && dates.length > 0 && `，${shortDate(startDate)} 出發，${shortDate(dates[dates.length - 1].checkOut)} 回程，${shortDate(homeDate)} 回到家`}
          </p>
          <ol className="mt-4 flex flex-col gap-2">
            {segments.map((segment, index) => {
              const season = dates ? seasonOf(dates[index].checkIn, timezone) : null;
              return (
                <li
                  key={index}
                  className={`${season ? seasonClass(season) : ""} flex items-center justify-between gap-2 rounded-2xl bg-season-bg px-4 py-3`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{segment.city || `第 ${index + 1} 個城市`}</span>
                    {dates && (
                      <span className="text-xs text-muted">
                        {shortDate(dates[index].checkIn)} – {shortDate(dates[index].checkOut)}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm text-season-deep">
                    {segment.nights} 晚{season && `・${seasonName(season)}`}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </aside>
    </form>
  );
}

function shiftDate(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
