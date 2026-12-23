"use client";

import type { AgentCard } from "@/common/board/types";
import {
  contextLabel,
  displayStateOf,
  permissionModeLabel,
  shellStatusLabel,
  shellStatusOf,
  useRestOverrides,
  UNSEEN_TURN_DOT,
  useUnseenTurns,
  type DisplayState,
  type RestOf,
  type ShellStatus,
} from "@/client/entities/agent";
import { formatElapsed, plainMessage } from "@/client/shared/lib/format";
import { WORKER_HANDOFF_PERCENT, handoffStateLabel } from "@/common/handoff/worker";
import type { ConductorScopeKind } from "@/common/orchestration/types";
import { colorKey } from "@/client/features/customize-canvas-color";
import type { GraphNode } from "../model/graph";
import { focusTitle } from "./FocusTab";

/** One to-do card the box belongs to, as its chip reads. */
export interface NodeCardChip {
  id: string;
  key: string;
  status: string | null;
}

/** What a box shows beyond the session itself; each line only where the canvas asks for it. */
export interface NodeExtras {
  /** The worktree (branch) it works in, on the all-projects canvas where the frame names only the project. */
  worktree?: string | null;
  cards?: NodeCardChip[];
  /** 시아가 열었어요 · 지휘자가 열었어요 · 내가 열었어요, on a project canvas. */
  openedBy?: string | null;
  onOpenCard?: (cardId: string) => void;
  /** 넘기기: the session writes a handoff document and a fresh session continues the work. */
  onHandOff?: () => void;
  focused?: boolean;
  onFocus?: () => void;
}

const NODE_STATE: Record<DisplayState, { label: string; tone: string; dot: string }> = {
  blocked: { label: "막힘", tone: "border-accent text-accent", dot: "bg-accent" },
  waiting: { label: "내 입력 대기", tone: "border-accent text-accent", dot: "bg-accent" },
  done: { label: "내 차례", tone: "border-ask text-ask", dot: "bg-ask" },
  working: { label: "작업 중", tone: "border-now text-now", dot: "bg-now animate-pulse" },
  paused: { label: "멈춤", tone: "border-accent text-accent", dot: "shadow-[inset_0_0_0_1.5px_var(--accent)]" },
  dormant: { label: "잠자는 중", tone: "border-dashed border-faint text-faint", dot: "shadow-[inset_0_0_0_1.5px_var(--faint)]" },
  idle: { label: "쉬는 중", tone: "border-hair text-muted", dot: "shadow-[inset_0_0_0_1.5px_var(--faint)]" },
};

export function nodeTitle(agent: AgentCard): string {
  // A name a person gave wins: the session's own (written in its transcript), then one given before its first message (`agent.title`).
  const custom = agent.session?.titleSource === "custom" ? agent.session.title : null;
  return custom ?? agent.title ?? agent.session?.title ?? agent.prompt?.split("\n")[0] ?? (agent.agentType === "shell" ? "터미널" : "제목 없음");
}

const MAX_WORKER_CHIPS = 3;

const SCOPE_TAG: Record<ConductorScopeKind, string> = { app: "앱", project: "프로젝트", worktree: "워크트리" };

const SHELL_TONE: Record<ShellStatus["kind"], { tone: string; dot: string }> = {
  serving: { tone: "border-done text-done", dot: "bg-done animate-pulse" },
  running: { tone: "border-now text-now", dot: "bg-now animate-pulse" },
  failed: { tone: "border-accent text-accent", dot: "bg-accent" },
};

function stateOf(agent: AgentCard, restOf: RestOf) {
  const shell = shellStatusOf(agent);
  return shell ? { label: shellStatusLabel(shell), ...SHELL_TONE[shell.kind] } : NODE_STATE[displayStateOf(agent, restOf)];
}

/** A shell's last line is the command it is running or last ran. */
function detailOf(agent: AgentCard): string {
  const command = agent.shell?.running?.command ?? agent.shell?.lastExit?.command;
  if (command) return `$ ${command}`;
  return plainMessage(agent.lastMessage) || agent.worktreeName;
}

interface NodeBoxProps {
  node: GraphNode;
  now: number;
  selected: boolean;
  /** The sessions this conductor conducts, on this board or another project's. */
  workers: AgentCard[];
  /** Resized taller than the default, so the last message gets every line that fits. */
  roomy?: boolean;
  extras?: NodeExtras;
}

/** One session on the canvas: state, elapsed time, title and the last message line. */
export function NodeBox({ node, now, selected, workers, roomy = false, extras = {} }: NodeBoxProps) {
  const { agent, outside } = node;
  const { restOf } = useRestOverrides();
  const state = stateOf(agent, restOf);
  const unseen = useUnseenTurns().isUnseen(agent);
  const conductor = agent.orchestration?.conductor ?? null;
  const hasMeta = Boolean(agent.model || agent.effort || agent.permissionMode || agent.context !== null);
  const handoff = agent.handoff ?? null;
  const canHandOff = agent.agentType === "claude" && !conductor?.bot && handoff?.phase !== "handing-off";
  const handOffDue = (agent.context?.percent ?? 0) >= WORKER_HANDOFF_PERCENT;
  return (
    <div
      data-color-key={colorKey({ scope: "card", id: agent.id })}
      className={`flex h-full flex-col gap-1 overflow-hidden rounded-[10px] border-[1.5px] bg-canvas-card-fill px-3 py-2.5 select-none ${
        conductor ? `${state.tone.split(" ").filter((name) => !name.startsWith("border-")).join(" ")} border-2 border-sia bg-linear-to-b from-sia/10 to-sia/10` : state.tone
      } ${outside ? "border-dashed" : ""} ${selected ? "ring-2 ring-fg ring-offset-2 ring-offset-canvas" : ""}`}
    >
      <p className="flex shrink-0 items-center gap-1.5 text-[11px] leading-none font-semibold tracking-[0.02em]">
        <span
          className={`size-1.5 shrink-0 rounded-full ${unseen ? UNSEEN_TURN_DOT : state.dot}`}
          title={unseen ? "아직 확인하지 않은 내 차례" : undefined}
        />
        {conductor && (
          <span className="truncate text-sia">
            {conductor.bot ? "시아 ·" : outside ? (outside.repo ? `${outside.repo} 프로젝트 시아 ·` : "시아 ·") : `시아 · ${SCOPE_TAG[conductor.scope.kind]} ·`}
          </span>
        )}
        {node.kind === "shell" && <span className="text-canvas-card-soft">터미널 ·</span>}
        <span className="shrink-0">{state.label}</span>
        <span className="ml-auto min-w-0 truncate font-normal text-canvas-card-soft">{formatElapsed(agent.stateSince, now)}</span>
        {canHandOff && (
          <button
            type="button"
            data-urgent={handOffDue}
            onClick={() => extras.onHandOff?.()}
            className={`shrink-0 rounded-[5px] px-1.5 py-0.5 ${handOffDue ? "bg-accent text-bg" : "font-normal text-canvas-card-soft shadow-[inset_0_0_0_1px_currentColor] hover:text-canvas-card-ink"}`}
          >
            넘기기
          </button>
        )}
        {extras.onFocus && (
          <button
            type="button"
            aria-label={`${nodeTitle(agent)} 세션 포커스`}
            aria-pressed={extras.focused ?? false}
            title={focusTitle(extras.focused ?? false)}
            onClick={() => extras.onFocus?.()}
            className="shrink-0 rounded-[5px] px-1.5 py-0.5 font-normal text-canvas-card-soft shadow-[inset_0_0_0_1px_currentColor] hover:text-canvas-card-ink aria-pressed:bg-fg aria-pressed:text-bg"
          >
            포커스
          </button>
        )}
      </p>
      {handoff && (
        <p className={`shrink-0 truncate text-[11px] leading-none font-semibold ${handoff.phase === "failed" ? "text-accent" : "text-now"}`}>{handoffStateLabel(handoff)}</p>
      )}
      <p className="shrink-0 truncate text-[14px] leading-snug font-bold text-canvas-card-ink">{nodeTitle(agent)}</p>
      {conductor ? (
        workers.length > 0 && (
          <p className="flex min-w-0 shrink-0 gap-1 overflow-hidden text-[11px] leading-none" title={workers.map(nodeTitle).join("\n")}>
            {workers.slice(0, MAX_WORKER_CHIPS).map((worker) => (
              <span key={worker.id} className="flex max-w-40 min-w-0 items-center gap-1 rounded-[5px] bg-sia/10 px-1.5 py-1 text-canvas-card-ink">
                <span className={`size-1.5 shrink-0 rounded-full ${stateOf(worker, restOf).dot}`} />
                <span className="truncate">{nodeTitle(worker)}</span>
              </span>
            ))}
            {workers.length > MAX_WORKER_CHIPS && <span className="py-1 text-canvas-card-soft">외 {workers.length - MAX_WORKER_CHIPS}</span>}
          </p>
        )
      ) : (
        // The one line that gives way: it takes only the room the other lines leave, and drops out when there is none.
        <p className={`min-h-0 flex-1 overflow-hidden text-[12px] text-canvas-card-soft ${roomy ? "leading-relaxed break-words whitespace-pre-line" : "text-ellipsis whitespace-nowrap"}`}>
          {detailOf(agent)}
        </p>
      )}
      {extras.openedBy && <p className="shrink-0 truncate text-[11px] leading-none text-canvas-card-soft">{extras.openedBy}</p>}
      {(extras.worktree || (extras.cards?.length ?? 0) > 0) && (
        <p className="flex min-w-0 shrink-0 items-center gap-1 overflow-hidden text-[11px] leading-none">
          {extras.worktree && <span className="max-w-40 min-w-0 truncate rounded-[5px] bg-tint px-1.5 py-1 font-mono text-canvas-card-ink">{extras.worktree}</span>}
          {extras.cards?.map((card) => (
            <button
              key={card.id}
              type="button"
              title="할 일 화면에서 이 카드 열기"
              onClick={() => extras.onOpenCard?.(card.id)}
              className="flex max-w-48 min-w-0 items-center gap-1 rounded-[5px] px-1.5 py-1 font-semibold text-focus shadow-[inset_0_0_0_1px_currentColor] hover:bg-focus/10"
            >
              <span aria-hidden>▢</span>
              <span className="truncate">{card.status ? `${card.key} · ${card.status}` : card.key}</span>
            </button>
          ))}
        </p>
      )}
      {hasMeta && (
        <p data-node-meta title={agent.context ? contextLabel(agent.context).title : undefined} className="mt-auto shrink-0 truncate text-[11px] leading-none font-medium text-focus tabular-nums">
          {[agent.model, agent.effort, permissionModeLabel(agent.permissionMode), agent.context ? `컨텍스트 ${contextLabel(agent.context).text}` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {agent.subagents.length > 0 && (
        <p className={`flex min-w-0 shrink-0 items-center ${hasMeta ? "" : "mt-auto"} gap-1.5 text-[11px] leading-none text-now`} title={agent.subagents.map((run) => `${run.description} — ${run.activity ?? "시작하는 중"}`).join("\n")}>
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-current" />
          <span className="shrink-0 font-semibold">서브 에이전트 {agent.subagents.length}</span>
          <span className="truncate text-canvas-card-soft">{agent.subagents[0]?.activity ?? agent.subagents[0]?.description}</span>
        </p>
      )}
    </div>
  );
}
