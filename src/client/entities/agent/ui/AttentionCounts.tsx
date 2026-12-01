/** How many sessions under one place want the person, and how many are working. */
export interface AttentionTally {
  needsInput: number;
  needsMe: number;
  working: number;
}

function dotClass({ needsInput, needsMe, working }: AttentionTally): string {
  if (needsInput > 0) return "animate-pulse bg-accent";
  if (needsMe > 0) return "bg-ask";
  if (working > 0) return "bg-now";
  return "shadow-[inset_0_0_0_1.5px_var(--faint)]";
}

interface AttentionProps {
  counts: AttentionTally;
}

/** The dot in front of a place: red pulse for input, orange for a turn waiting on the person, blue for work. */
export function AttentionDot({ counts }: AttentionProps) {
  return <span aria-hidden className={`size-2 shrink-0 rounded-full ${dotClass(counts)}`} />;
}

/** The numbers after a place: sessions waiting for input, waiting on the person, and working. */
export function AttentionCounts({ counts }: AttentionProps) {
  return (
    <span className="flex items-center gap-1.5 text-[11px] font-semibold">
      {counts.needsInput > 0 && (
        <span title="입력이 필요한 세션" className="rounded-full bg-accent px-1.5 py-0.5 leading-none text-accent-ink">
          입력 {counts.needsInput}
        </span>
      )}
      {counts.needsMe > 0 && (
        <span data-needs-me title="내 차례인 세션" className="text-ask">
          {counts.needsMe}
        </span>
      )}
      {counts.working > 0 && (
        <span data-working title="작업 중인 세션" className="text-now">
          {counts.working}
        </span>
      )}
    </span>
  );
}
