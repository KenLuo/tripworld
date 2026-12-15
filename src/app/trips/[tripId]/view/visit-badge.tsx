/** 造訪紀錄（#122）：以前的行程去過這個地方時標示「二訪」「三訪」。 */
export function VisitBadge({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <span className="rounded-full border border-brand/40 px-2 py-0.5 text-xs text-brand" data-testid="visit-badge">
      {label}
    </span>
  );
}
