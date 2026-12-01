"use client";

import { AIRPORTS } from "@/places/airports";

// 出發地機場的選單；預設值由伺服器依連線位置推定（台灣為桃園）。
export function AirportSelect({ value, onChange, label = "出發地機場" }: { value: string; onChange: (code: string) => void; label?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {AIRPORTS.map((a) => (
          <option key={a.code} value={a.code}>
            {a.city}・{a.name}（{a.code}）
          </option>
        ))}
      </select>
    </label>
  );
}

export const OFFSET_LABELS = ["當天", "隔天", "第三天", "第四天"] as const;

/** 往返所需天數：當天、隔天…… */
export function OffsetSelect({ value, onChange, label }: { value: number; onChange: (days: number) => void; label: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <select className="field" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}>
        {OFFSET_LABELS.map((text, days) => (
          <option key={days} value={days}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
