"use client";

import { useState, useTransition } from "react";

import { createTripAction } from "../actions";
import { segmentDates, shortDate } from "../format";

const TIMEZONES = [
  "Europe/Lisbon",
  "Europe/Athens",
  "Europe/Madrid",
  "Europe/Paris",
  "Europe/Rome",
  "Europe/London",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Asia/Bangkok",
  "Asia/Taipei",
];

const input =
  "w-full rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900";

export function NewTripForm() {
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [timezone, setTimezone] = useState("");
  const [segments, setSegments] = useState([{ city: "", nights: 3 }]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const total = segments.reduce((sum, s) => sum + (Number(s.nights) || 0), 0);
  const dates = startDate ? segmentDates(startDate, segments.map((s) => Number(s.nights) || 0)) : null;
  const update = (index: number, patch: Partial<(typeof segments)[number]>) =>
    setSegments((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await createTripAction({ title, startDate, timezone, segments });
          if (result?.error) setError(result.error);
        });
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-sm">行程名稱</span>
        <input className={input} value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="葡萄牙之旅" />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm">出發日期</span>
          <input className={input} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">目的地時區</span>
          <input
            className={input}
            list="timezones"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            required
            placeholder="Europe/Lisbon"
            autoCapitalize="off"
          />
          <datalist id="timezones">
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </label>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm">城市與晚數（依順序）</legend>
        {segments.map((segment, index) => (
          <div key={index} className="flex items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-xs text-neutral-500">
                第 {index + 1} 個城市
                {dates && ` ・ ${shortDate(dates[index].checkIn)} 起`}
              </span>
              <input
                className={input}
                value={segment.city}
                onChange={(e) => update(index, { city: e.target.value })}
                required
                aria-label={`第 ${index + 1} 個城市`}
                placeholder="里斯本"
              />
            </label>
            <label className="flex w-20 flex-col gap-1">
              <span className="text-xs text-neutral-500">晚數</span>
              <input
                className={input}
                type="number"
                min={1}
                inputMode="numeric"
                value={segment.nights}
                onChange={(e) => update(index, { nights: Number(e.target.value) })}
                required
                aria-label={`第 ${index + 1} 個城市的晚數`}
              />
            </label>
            {segments.length > 1 && (
              <button
                type="button"
                onClick={() => setSegments((rows) => rows.filter((_, i) => i !== index))}
                className="px-2 py-2 text-sm text-red-700 dark:text-red-400"
                aria-label={`移除第 ${index + 1} 個城市`}
              >
                移除
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setSegments((rows) => [...rows, { city: "", nights: 2 }])}
          className="self-start text-sm underline"
        >
          ＋ 加一個城市
        </button>
      </fieldset>

      <p className="text-sm text-neutral-600 dark:text-neutral-300">
        共 {total} 晚
        {dates && dates.length > 0 && `，${shortDate(dates[dates.length - 1].checkOut)} 回程`}
      </p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-neutral-900 px-4 py-3 text-white disabled:opacity-50 dark:bg-white dark:text-neutral-900"
      >
        {pending ? "建立中…" : "建立行程"}
      </button>
    </form>
  );
}
