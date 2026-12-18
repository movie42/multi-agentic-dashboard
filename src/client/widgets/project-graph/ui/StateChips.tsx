"use client";

import { STATE_CHIPS, type StateChip } from "@/client/entities/agent";

interface StateChipsProps {
  sessions: number;
  counts: Record<StateChip, number>;
  on: readonly StateChip[];
  onToggle: (chip: StateChip) => void;
  onClear: () => void;
}

const CHIP: Record<StateChip, { label: string; off: string; on: string }> = {
  myTurn: { label: "내 차례", off: "text-ask", on: "bg-ask text-bg" },
  working: { label: "작업 중", off: "text-now", on: "bg-now text-bg" },
  paused: { label: "중단", off: "text-accent", on: "bg-accent text-bg" },
  waiting: { label: "대기", off: "text-muted", on: "bg-muted text-bg" },
  terminal: { label: "터미널", off: "text-muted", on: "bg-fg text-bg" },
};

/** The canvas's session counts, each one a chip that narrows the canvas to its sessions. */
export function StateChips({ sessions, counts, on, onToggle, onClear }: StateChipsProps) {
  return (
    <div role="group" aria-label="세션 상태로 거르기" className="flex flex-wrap items-center gap-1.5 text-[12px]">
      <span className="mr-0.5 text-muted">세션 {sessions}</span>
      {STATE_CHIPS.map((chip) => {
        const pressed = on.includes(chip);
        const tone = CHIP[chip];
        return (
          <button
            key={chip}
            type="button"
            aria-pressed={pressed}
            onClick={() => onToggle(chip)}
            title={pressed ? `${tone.label} 거르기 끄기` : `${tone.label} 세션만 보기`}
            className={`rounded-full px-2.5 py-1 leading-none font-semibold ${
              pressed ? tone.on : `bg-bg ${tone.off} shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint`
            }`}
          >
            {tone.label} {counts[chip]}
          </button>
        );
      })}
      {on.length > 0 && (
        <button type="button" onClick={onClear} className="ml-1 text-muted hover:text-fg">
          모두 보기
        </button>
      )}
    </div>
  );
}
