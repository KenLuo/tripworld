"use client";

import { useState } from "react";

import { AiDraftForm } from "./ai-draft-form";
import { NewTripForm } from "./new-trip-form";

// 建立行程的兩種方式：先請 AI 擬草案（預設），或自己直接排城市與晚數。
export function NewTripTabs({
  wishes,
  defaultTab,
  defaultAirport,
}: {
  wishes: { id: string; title: string }[];
  defaultTab: "ai" | "manual";
  defaultAirport: string;
}) {
  const [tab, setTab] = useState(defaultTab);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="建立方式">
        {(
          [
            ["ai", "AI 幫我擬草案"],
            ["manual", "我自己安排"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={`rounded-full px-4 py-2 text-sm ${tab === value ? "bg-ink text-paper" : "border border-line bg-card text-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "ai" ? <AiDraftForm defaultAirport={defaultAirport} /> : <NewTripForm wishes={wishes} defaultAirport={defaultAirport} />}
    </div>
  );
}
