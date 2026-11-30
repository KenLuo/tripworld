"use client";

import { useState, useTransition } from "react";

import type { TripPage } from "@/trip/read";

import { UsersIcon } from "../../_ui/icons";
import { addEditorAction, removeEditorAction } from "../actions";

const ROLE_LABELS = { owner: "擁有者", editor: "同行編輯者" } as const;

export function Members({ tripId, members }: { tripId: string; members: TripPage["members"] }) {
  const [email, setEmail] = useState("");
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>({});
  const [pending, startTransition] = useTransition();

  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-5 shadow-soft">
      <h2 className="flex items-center gap-2 font-semibold">
        <UsersIcon size={18} /> 同行成員
      </h2>
      <ul className="flex flex-col">
        {members.map((member) => (
          <li key={member.userId} className="flex items-center justify-between gap-2 border-b border-line/70 py-2.5 last:border-0">
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper text-sm font-semibold text-muted">
                {member.name.slice(0, 1)}
              </span>
              <span className="min-w-0">
                <span className="block truncate">{member.name}</span>
                <span className="block truncate text-xs text-muted">{member.email}</span>
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end text-xs">
              <span className="text-muted">{ROLE_LABELS[member.role]}</span>
              {member.role === "editor" && (
                <button
                  type="button"
                  disabled={pending}
                  className="text-danger underline underline-offset-2"
                  onClick={() =>
                    startTransition(async () => setFeedback(await removeEditorAction(tripId, member.userId)))
                  }
                >
                  移除
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await addEditorAction(tripId, email);
            setFeedback(result);
            if (!result.error) setEmail("");
          });
        }}
      >
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="家人的 Google 信箱"
          aria-label="成員信箱"
          className="field min-w-0 flex-1"
        />
        <button type="submit" disabled={pending} className="btn-primary shrink-0">
          加入
        </button>
      </form>
      <p className="text-xs text-muted">對方需在邀請名單內，並且至少登入過一次。</p>
      {feedback.message && <p className="text-sm text-ok">{feedback.message}</p>}
      {feedback.error && (
        <p role="alert" className="text-sm text-danger">
          {feedback.error}
        </p>
      )}
    </section>
  );
}
