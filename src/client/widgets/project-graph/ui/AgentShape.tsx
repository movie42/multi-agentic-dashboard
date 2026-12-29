"use client";

import { displayStateOf, useRestOverrides, type DisplayState } from "@/client/entities/agent";
import { plainMessage } from "@/client/shared/lib/format";
import { resolveAgent, type AgentRole, type AgentShape as Shape } from "@/common/roles/roles";
import type { SketchAgent, SketchRect } from "@/common/sketch/types";
import type { GraphNode } from "../model/graph";
import { nodeTitle } from "./NodeBox";

/** What an agent shape needs from the canvas around it. */
export interface CanvasAgentContext {
  roles: readonly AgentRole[];
  /** The session a started shape holds, while the board knows it. */
  sessionOf: (sessionId: string) => GraphNode | undefined;
  /** Whether this is an open session a message can go to; a shell is not one, since it would run the words. */
  takesPrompt?: (sessionId: string) => boolean;
  /** Folders an agent outside every worktree frame can work in. */
  folders: ReadonlyArray<{ path: string; name: string }>;
  /** The worktree folder of the frame the shape sits in. */
  folderOf: (item: SketchAgent) => string | null;
  /** Start a shape's session with no task; the task is then typed in the session panel. */
  onStart: (itemId: string) => void;
  onFolder: (itemId: string, cwd: string) => void;
  /** Open the started session in the side panel. */
  onOpen: (sessionId: string) => void;
  /** Open the agent that works on a simulator in the side panel. */
  onDevice?: (udid: string) => void;
  /** Send a memo's words to a running session as a message. */
  onResend: (sessionId: string, text: string) => void;
  /** Puts the agent's last answer into a session box once: a person hands the work over. */
  onHandoff: (fromSessionId: string, toSessionId: string) => void;
}

const STATE: Record<DisplayState, { label: string; dot: string }> = {
  blocked: { label: "막힘", dot: "bg-accent" },
  waiting: { label: "내 입력 대기", dot: "bg-accent" },
  done: { label: "내 차례", dot: "bg-ask" },
  working: { label: "작업 중", dot: "bg-now animate-pulse" },
  paused: { label: "멈춤", dot: "shadow-[inset_0_0_0_1.5px_var(--accent)]" },
  dormant: { label: "잠자는 중", dot: "shadow-[inset_0_0_0_1.5px_var(--faint)]" },
  idle: { label: "쉬는 중", dot: "shadow-[inset_0_0_0_1.5px_var(--faint)]" },
};

const points = (list: Array<[number, number]>) => list.map(([x, y]) => `${x},${y}`).join(" ");

function starPoints({ x, y, w, h }: SketchRect): string {
  const cx = x + w / 2;
  const cy = y + h / 2;
  return points(
    Array.from({ length: 10 }, (_, index): [number, number] => {
      const angle = -Math.PI / 2 + (index * Math.PI) / 5;
      const scale = index % 2 === 0 ? 1 : 0.45;
      return [cx + (w / 2) * scale * Math.cos(angle), cy + (h / 2) * scale * Math.sin(angle)];
    }),
  );
}

/** The outline for each shape inside the item's box. */
export function Outline({ shape, box, className }: { shape: Shape; box: SketchRect; className: string }) {
  const { x, y, w, h } = box;
  switch (shape) {
    case "rect":
      return <rect x={x} y={y} width={w} height={h} rx={8} className={className} />;
    case "terminal":
      return <rect x={x} y={y} width={w} height={h} rx={h / 2} className={className} />;
    case "diamond":
      return <polygon points={points([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]])} className={className} />;
    case "parallelogram": {
      const s = Math.min(w * 0.15, 30);
      return <polygon points={points([[x + s, y], [x + w, y], [x + w - s, y + h], [x, y + h]])} className={className} />;
    }
    case "hexagon": {
      const s = Math.min(w * 0.2, h * 0.5);
      return <polygon points={points([[x + s, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x + s, y + h], [x, y + h / 2]])} className={className} />;
    }
    case "cylinder": {
      const e = Math.min(h * 0.12, 16);
      return (
        <path
          d={`M ${x} ${y + e} A ${w / 2} ${e} 0 0 1 ${x + w} ${y + e} L ${x + w} ${y + h - e} A ${w / 2} ${e} 0 0 1 ${x} ${y + h - e} Z M ${x} ${y + e} A ${w / 2} ${e} 0 0 0 ${x + w} ${y + e}`}
          className={className}
        />
      );
    }
    case "document": {
      const d = Math.min(h * 0.1, 14);
      return <path d={`M ${x} ${y} H ${x + w} V ${y + h - d} C ${x + w * 0.75} ${y + h - 3 * d} ${x + w * 0.25} ${y + h + d} ${x} ${y + h - d} Z`} className={className} />;
    }
    case "circle":
      return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} className={className} />;
    case "star":
      return <polygon points={starPoints(box)} className={className} />;
  }
}

/** Pointed and round shapes leave less room inside, so their text sits further in. */
const INSET: Record<Shape, { x: number; y: number }> = {
  rect: { x: 0.04, y: 0.06 },
  terminal: { x: 0.12, y: 0.08 },
  parallelogram: { x: 0.12, y: 0.06 },
  hexagon: { x: 0.18, y: 0.08 },
  cylinder: { x: 0.05, y: 0.16 },
  document: { x: 0.05, y: 0.05 },
  circle: { x: 0.16, y: 0.16 },
  diamond: { x: 0.24, y: 0.24 },
  star: { x: 0.3, y: 0.32 },
};

interface AgentShapeProps {
  item: SketchAgent;
  agents: CanvasAgentContext;
  /** The canvas color classes for the outline and its fill. */
  tint: { stroke: string; fill: string };
}

function Running({ node }: { node: GraphNode }) {
  const { restOf } = useRestOverrides();
  const state = STATE[displayStateOf(node.agent, restOf)];
  const last = plainMessage(node.agent.lastMessage);
  return (
    <>
      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${state.dot}`} />
        {state.label}
      </span>
      <span className="line-clamp-2 text-[13px] leading-snug font-semibold text-fg">{nodeTitle(node.agent)}</span>
      {last && <span className="line-clamp-3 text-[12px] leading-snug text-muted">{last}</span>}
    </>
  );
}

/** An agent on the canvas, drawn as its shape: empty until started, then the session inside. A click on it opens the session panel. */
export function AgentShape({ item, agents, tint }: AgentShapeProps) {
  const { role, model } = resolveAgent(agents.roles, item);
  const node = item.sessionId ? agents.sessionOf(item.sessionId) : undefined;
  const cwd = item.cwd ?? agents.folderOf(item);
  const inset = INSET[item.shape];
  const inner = { x: item.x + item.w * inset.x, y: item.y + item.h * inset.y, w: item.w * (1 - inset.x * 2), h: item.h * (1 - inset.y * 2) };
  const ink = item.color === "ink";
  const outline = item.sessionId
    ? `${ink ? "fill-bg" : tint.fill} ${tint.stroke}`
    : `${ink ? "fill-bg stroke-faint" : `${tint.fill} ${tint.stroke}`} [stroke-dasharray:6_4]`;
  return (
    <>
      <g data-shape={item.shape} className="cursor-pointer">
        <Outline shape={item.shape} box={item} className={`stroke-[2] ${outline}`} />
      </g>
      <foreignObject x={inner.x} y={inner.y} width={inner.w} height={inner.h} className="cursor-pointer overflow-visible">
        <div className="flex h-full w-full flex-col gap-1 overflow-hidden">
          <span className="flex items-center gap-1 text-[10px] font-semibold text-faint">
            <span>{role.name}</span>
            <span aria-hidden>·</span>
            <span>{model}</span>
          </span>
          {item.sessionId ? (
            node ? (
              <Running node={node} />
            ) : (
              <span className="text-[12px] text-muted">시작하는 중</span>
            )
          ) : cwd === null ? (
            <select
              aria-label="작업 폴더"
              value=""
              onChange={(event) => agents.onFolder(item.id, event.target.value)}
              onPointerDown={(event) => event.stopPropagation()}
              className="pointer-events-auto rounded-[6px] bg-tint px-1.5 py-1 text-[11px] text-fg"
            >
              <option value="" disabled>
                작업 폴더 고르기
              </option>
              {agents.folders.map((folder) => (
                <option key={folder.path} value={folder.path}>
                  {folder.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[13px] leading-snug text-faint">눌러서 세션을 열어요</span>
          )}
        </div>
      </foreignObject>
    </>
  );
}
