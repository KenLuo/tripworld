"use client";

import { useState, useTransition } from "react";

import type { TripPage } from "@/trip/read";

import { addEditorAction, removeEditorAction } from "../actions";

const ROLE_LABELS = { owner: "擁有者", editor: "同行編輯者" } as const;

export function Members({ tripId, members }: { tripId: string; members: TripPage["members"] }) {
  const [email, setEmail] = useState("");
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>({});
  const [pending, startTransition] = useTransition();

  return (
    <section className="flex flex-col gap-3 border-t border-neutral-200 pt-6 dark:border-neutral-800">
      <h2 className="text-lg font-semibold">同行成員</h2>
      <ul className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-800">
        {members.map((member) => (
          <li key={member.userId} className="flex items-center justify-between gap-2 py-2">
            <span className="min-w-0">
              <span className="block truncate">{member.name}</span>
              <span className="block truncate text-xs text-neutral-500">{member.email}</span>
            </span>
            <span className="flex shrink-0 items-center gap-3 text-sm">
              <span className="text-neutral-500">{ROLE_LABELS[member.role]}</span>
              {member.role === "editor" && (
                <button
                  type="button"
                  disabled={pending}
                  className="text-red-700 underline dark:text-red-400"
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
          className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-white disabled:opacity-50 dark:bg-white dark:text-neutral-900"
        >
          加入
        </button>
      </form>
      <p className="text-xs text-neutral-500">對方需在邀請名單內，並且至少登入過一次。</p>
      {feedback.message && <p className="text-sm text-green-700 dark:text-green-400">{feedback.message}</p>}
      {feedback.error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {feedback.error}
        </p>
      )}
    </section>
  );
}
