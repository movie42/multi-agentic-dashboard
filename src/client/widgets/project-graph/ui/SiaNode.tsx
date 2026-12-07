"use client";

import { contextLabel } from "@/client/entities/agent";
import { plainMessage } from "@/client/shared/lib/format";
import type { GraphNode, SiaSpot } from "../model/graph";

export interface SiaChildren {
  conductors: number;
  sessions: number;
  terminals: number;
}

/** What 시아 opened herself among the boxes on this canvas; workers her conductors opened are not hers. */
export function siaChildren(spot: SiaSpot, nodes: Iterable<GraphNode>): SiaChildren {
  const own = [...nodes].filter((node) => spot.agent !== null && node.agent.parentId === spot.agent.id);
  return {
    conductors: own.filter((node) => node.kind === "conductor").length,
    sessions: own.filter((node) => node.kind === "session").length,
    terminals: own.filter((node) => node.kind === "shell").length,
  };
}

const CHIPS: { key: keyof SiaChildren; label: string }[] = [
  { key: "conductors", label: "지휘" },
  { key: "sessions", label: "세션" },
  { key: "terminals", label: "터미널" },
];

function stateLine(spot: SiaSpot): { label: string; dot: string } {
  const state = spot.agent?.state;
  if (!spot.agent) return { label: "잠듦", dot: "shadow-[inset_0_0_0_1.5px_var(--faint)]" };
  if (state === "working") return { label: "작업 중", dot: "bg-now animate-pulse" };
  if (state === "waiting" || state === "blocked") return { label: "내 입력 대기", dot: "bg-accent" };
  return { label: "쉬는 중", dot: "shadow-[inset_0_0_0_1.5px_var(--faint)]" };
}

interface SiaNodeProps {
  spot: SiaSpot;
  opened: SiaChildren;
  selected: boolean;
}

/**
 * 시아 on the canvas. In the middle of the all-projects canvas she is the big orange box everything
 * she opened hangs from; on a project canvas she is a dashed spot over the conductors. Pressing her
 * opens her chat.
 */
export function SiaNode({ spot, opened: children, selected }: SiaNodeProps) {
  const state = stateLine(spot);
  const total = children.conductors + children.sessions + children.terminals;
  const ring = selected ? "ring-2 ring-fg ring-offset-2 ring-offset-canvas" : "";
  const counts = CHIPS.filter((chip) => children[chip.key] > 0);

  if (spot.ghost) {
    return (
      <div
        title="시아와 대화 열기"
        className={`flex h-full cursor-pointer items-center gap-3 rounded-[12px] border-[1.5px] border-dashed border-accent bg-accent/8 px-3 select-none ${total === 0 ? "opacity-50" : ""} ${ring}`}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-[14px] font-bold text-accent-ink">S</span>
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="text-[14px] font-bold text-canvas-card-ink">시아</span>
          <span className="truncate text-[12px] text-canvas-card-soft">
            {total === 0 ? "이 프로젝트에 연 것 없음" : `이 프로젝트에서 ${counts.map((chip) => `${chip.label} ${children[chip.key]}`).join(" · ")}`}
          </span>
        </span>
      </div>
    );
  }

  const asleep = spot.agent === null;
  return (
    <div
      title={asleep ? "시아가 잠들어 있어요. 눌러서 깨워요" : "시아와 대화 열기"}
      className={`flex h-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[18px] border-2 px-4 py-3 text-center select-none ${
        asleep ? "border-dashed border-faint bg-canvas-card-fill text-muted" : "border-accent bg-accent/10 shadow-[0_0_0_6px_color-mix(in_srgb,var(--accent)_12%,transparent)]"
      } ${ring}`}
    >
      <span className={`flex size-10 items-center justify-center rounded-full text-[18px] font-bold ${asleep ? "bg-tint text-muted" : "bg-accent text-accent-ink"}`}>S</span>
      <span className="text-[17px] leading-none font-bold text-canvas-card-ink">시아</span>
      <span className="flex items-center gap-1.5 text-[12px] text-canvas-card-soft">
        <span className={`size-1.5 rounded-full ${state.dot}`} />
        {state.label}
        {spot.agent?.context && (
          <span className="tabular-nums" title={contextLabel(spot.agent.context).title}>
            · ctx {contextLabel(spot.agent.context).text}
          </span>
        )}
      </span>
      {counts.length > 0 && (
        <span className="flex flex-wrap justify-center gap-1 text-[11px] font-semibold">
          {counts.map((chip) => (
            <span key={chip.key} className="rounded-[5px] bg-accent/15 px-1.5 py-0.5 text-accent">
              {chip.label} {children[chip.key]}
            </span>
          ))}
        </span>
      )}
      {spot.agent && (
        <span className="w-full truncate text-[12px] text-canvas-card-soft">{plainMessage(spot.agent.lastMessage) || (total === 0 ? "연 것 없음" : "")}</span>
      )}
    </div>
  );
}
