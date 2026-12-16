"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import { flowDocsOf } from "@/common/workflow/steps";
import type { StepStatus, WorkflowStep } from "@/common/workflow/types";
import { displayStateOf, useRestOverrides } from "@/client/entities/agent";
import { DevPortBadges } from "@/client/entities/dev-ports";
import { filesHref } from "@/client/entities/files";
import { useUncommittedCount } from "@/client/entities/git-graph";
import { colorKey } from "@/client/features/customize-canvas-color";
import { WorktreeCommandButtons } from "@/client/features/run-project-command";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ContextMenu, MenuItem, type MenuPoint } from "@/client/shared/ui/ContextMenu";
import type { SessionArea } from "@/client/entities/session-area";
import { AREA_HEAD, CLUSTER_HEAD, PROJECT_HEAD, type Rect } from "../model/layout";

const STEP_DOT: Record<StepStatus, string> = {
  done: "bg-done",
  now: "bg-now",
  ask: "bg-ask",
  wait: "bg-faint",
  skip: "bg-faint opacity-50",
};

interface ClusterFrameProps {
  id: string;
  rect: Rect;
  worktree: WorktreeSummary;
  steps: WorkflowStep[] | null;
  /** The page to open while a question round waits for answers. */
  roundDoc: string | null;
  sessions: number;
  empty: boolean;
  onOpen: () => void;
  onOpenDoc: (target: string) => void;
  /** How wide the header is with nothing cut off, whenever that changes. */
  onMeasureHead?: (width: number) => void;
}

/** A worktree header's side padding (px-4) on both sides and the gap (gap-2) between its two halves. */
const HEAD_SPARE = 16 * 2 + 8;
/** A project header's side padding (px-5) on both sides and the gap (gap-2.5) between its two halves. */
const PROJECT_HEAD_SPARE = 20 * 2 + 10;

const stopPropagation = (event: React.SyntheticEvent) => event.stopPropagation();

/**
 * Refs for a frame header's two halves, and a report of how wide the header is with nothing cut off
 * whenever that changes. Both halves never shrink, so their widths are what the header needs whatever
 * the frame's width is now.
 */
function useHeadWidth(spare: number, onMeasure: ((width: number) => void) | undefined) {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const report = useEffectEvent((width: number) => onMeasure?.(width));
  useEffect(() => {
    const left = leftRef.current;
    const right = rightRef.current;
    if (!left || !right || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => report(Math.ceil(left.offsetWidth + right.offsetWidth + spare)));
    observer.observe(left);
    observer.observe(right);
    return () => observer.disconnect();
  }, [spare]);
  return { leftRef, rightRef };
}

/** The one wording every empty header slot uses, so a quiet worktree reads the same everywhere. */
const emptySlot = (label: string) => `${label} 없음`;
const EMPTY_SLOT = "shrink-0 text-canvas-worktree-soft opacity-70";
const HEAD_ICON = "flex size-6 shrink-0 items-center justify-center rounded-[6px] hover:bg-tint-2 disabled:hover:bg-transparent [&>svg]:size-3.5";

const PR_STATE_BADGE = { draft: "bg-pr-draft", review: "bg-pr-review", merge: "bg-pr", closed: "bg-pr-closed" } as const;
const prState = (pr: { state: "OPEN" | "MERGED" | "CLOSED"; isDraft: boolean }): keyof typeof PR_STATE_BADGE =>
  pr.state === "MERGED" ? "merge" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "review";

const HEAD_COUNT ="shrink-0 rounded-[6px] px-1 py-1 -mx-1 hover:bg-tint-2";

const JIRA_CHIP = "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-bg px-1.5 py-0.5 font-semibold shadow-[inset_0_0_0_1px_var(--hair)]";

/** A worktree as a dashed frame; dragging its header moves every session in it. */
export function ClusterFrame({ id, rect, worktree, steps, roundDoc, sessions, empty, onOpen, onOpenDoc, onMeasureHead }: ClusterFrameProps) {
  const [flowMenu, setFlowMenu] = useState<MenuPoint | null>(null);
  const { leftRef, rightRef } = useHeadWidth(HEAD_SPARE, onMeasureHead);
  const current = steps?.findIndex((step) => step.status === "now" || step.status === "ask") ?? -1;
  const pr = worktree.pullRequest.kind === "found" ? { ...worktree.pullRequest, label: prState(worktree.pullRequest) } : null;
  const { jira } = worktree;
  const jiraStatus = jira.kind === "found" ? jira.status : jira.kind === "unknown" ? "조회 실패" : null;
  const jiraChip =
    jira.kind !== "not-applicable" && jiraStatus ? (
      <>
        <span className="font-mono text-[10px] opacity-60">Jira</span>
        <span>{`${jira.key} · ${jiraStatus}`}</span>
      </>
    ) : null;
  const jiraUrl = jira.kind !== "not-applicable" ? jira.url : null;
  const flowDocs = flowDocsOf(worktree.flowTasks[0]);
  // Many frames share the canvas, so they check less often than the worktree panel does.
  const changeCount = useUncommittedCount(worktree.path, 10_000);
  const openFlow = (event: React.MouseEvent<HTMLButtonElement>) => {
    const [only] = flowDocs;
    if (flowDocs.length === 1 && only) {
      onOpenDoc(only.target);
      return;
    }
    setFlowMenu({ x: event.clientX, y: event.clientY });
  };
  const flowStatus = (
    <>
      {steps && steps.length > 0 && (
        <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
          {steps.map((step) => (
            <span key={step.key} className={`size-1.5 rounded-full ${STEP_DOT[step.status]}`} />
          ))}
        </span>
      )}
      {steps && current >= 0 && (
        <span className="shrink-0 text-canvas-worktree-soft">
          {current + 1}/{steps.length} {steps[current]?.label}
        </span>
      )}
    </>
  );
  return (
    // The whole frame is the worktree, so a press on its header text or its empty notice lands on the worktree too.
    <g data-cluster={id} data-color-key={colorKey({ scope: "worktree", id: worktree.worktreeId })}>
      <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={14} strokeDasharray="6 5" strokeWidth={1.3} className="fill-canvas-worktree-fill stroke-canvas-worktree-line" />
      <foreignObject x={rect.x} y={rect.y} width={rect.w} height={CLUSTER_HEAD}>
        <div data-drag="cluster" data-id={id} className="flex h-full cursor-grab flex-col justify-center gap-2 px-4 text-[12px] leading-none text-canvas-worktree-ink select-none active:cursor-grabbing">
          {/* Who it is, with counts and buttons that never leave their place. */}
          <div data-testid="frame-title" className="flex items-center gap-2">
            <div ref={leftRef} className="flex shrink-0 items-center gap-2">
              <span className="shrink-0 text-[10px] font-semibold tracking-[0.08em] text-canvas-worktree-soft">{worktree.isMain ? "MAIN" : "WORKTREE"}</span>
              <span className="font-bold whitespace-nowrap">{worktree.name}</span>
            </div>
            <div ref={rightRef} className="ml-auto flex shrink-0 items-center gap-2">
              <button type="button" onClick={onOpen} title="워크트리를 열어 세션 목록 보기" className={`${HEAD_COUNT} text-canvas-worktree-soft`}>
                세션 {sessions}
              </button>
              <button
                type="button"
                onClick={() => window.open(filesHref(worktree.path, { view: "changes" }), "_blank", "noopener")}
                title="커밋 안 한 변경을 새 창으로 열기"
                className={`${HEAD_COUNT} tabular-nums ${changeCount > 0 ? "font-semibold text-ask" : "text-canvas-worktree-soft"}`}
              >
                변경 {changeCount}
              </button>
              <span className="flex shrink-0 items-center">
                <button
                  type="button"
                  aria-label="문서 열기"
                  disabled={!roundDoc && flowDocs.length === 0}
                  // A waiting question round comes first; otherwise the task's own flow documents.
                  onClick={(event) => (roundDoc ? onOpenDoc(roundDoc) : openFlow(event))}
                  title={
                    roundDoc
                      ? "답을 기다리는 질문 라운드의 문서를 열어요"
                      : flowDocs.length > 0
                        ? flowDocs.length === 1
                          ? "연결된 flow 문서 열기"
                          : "연결된 flow 문서 고르기"
                        : "연결된 flow 문서가 없어요"
                  }
                  className={`${HEAD_ICON} ${roundDoc ? "text-ask" : ""} disabled:text-canvas-worktree-soft disabled:opacity-50`}
                >
                  {ACTION_ICONS.doc}
                </button>
                <button
                  type="button"
                  aria-label="파일 · 깃"
                  onClick={() => window.open(filesHref(worktree.path), "_blank", "noopener")}
                  title={`파일 탐색기와 깃 그래프를 새 창으로 열기${changeCount > 0 ? ` · 커밋 안 한 변경 ${changeCount}개` : ""}`}
                  className={HEAD_ICON}
                >
                  {ACTION_ICONS.files}
                </button>
                <button type="button" aria-label="워크트리 열기" onClick={onOpen} title="워크트리 열기" className={HEAD_ICON}>
                  {ACTION_ICONS.worktree}
                </button>
              </span>
            </div>
          </div>
          {/* Where its work stands: every slot stays, an empty one says so. */}
          <div data-testid="frame-info" className="flex min-w-0 items-center gap-2 overflow-hidden text-[11px] whitespace-nowrap">
            {!jiraChip ? (
              <span data-testid="frame-jira" className={EMPTY_SLOT}>
                {emptySlot("Jira")}
              </span>
            ) : jiraUrl ? (
              <button
                type="button"
                data-testid="frame-jira"
                onClick={() => window.open(jiraUrl, "_blank", "noopener")}
                title="Jira 이슈를 브라우저로 열기"
                className={`${JIRA_CHIP} hover:bg-fg hover:text-bg`}
              >
                {jiraChip}
              </button>
            ) : (
              <span data-testid="frame-jira" className={JIRA_CHIP}>
                {jiraChip}
              </span>
            )}
            <span data-testid="frame-flow" className="flex shrink-0 items-center">
              {!steps || steps.length === 0 ? (
                <span className={EMPTY_SLOT}>{emptySlot("진행")}</span>
              ) : flowDocs.length > 0 ? (
                <button
                  type="button"
                  onClick={openFlow}
                  title={flowDocs.length === 1 ? "연결된 flow 문서 열기" : "연결된 flow 문서 고르기"}
                  className="flex shrink-0 items-center gap-2 underline decoration-faint underline-offset-[3px] hover:decoration-current"
                >
                  {flowStatus}
                </button>
              ) : (
                <span className="flex shrink-0 items-center gap-2">{flowStatus}</span>
              )}
            </span>
            <span data-testid="frame-pr" className="flex shrink-0 items-center">
              {pr ? (
                <button
                  type="button"
                  onClick={() => onOpenDoc(pr.url)}
                  title="PR 열기"
                  className="flex shrink-0 items-center gap-1.5 font-semibold underline decoration-faint underline-offset-[3px] hover:decoration-current"
                >
                  PR #{pr.number}
                  <span className={`rounded-full px-1.5 py-px text-[10px] leading-[1.4] text-st-ink no-underline ${PR_STATE_BADGE[pr.label]}`}>
                    {pr.label}
                  </span>
                </button>
              ) : (
                <span className={EMPTY_SLOT}>
                  {worktree.pullRequest.kind === "unknown"
                    ? "PR 확인 실패"
                    : worktree.pullRequest.kind === "loading"
                      ? "PR 확인 중"
                      : emptySlot("PR")}
                </span>
              )}
            </span>
            <span data-testid="frame-ports" className="flex shrink-0 items-center">
              <DevPortBadges worktreePath={worktree.path} fallback={<span className={EMPTY_SLOT}>{emptySlot("포트")}</span>} />
            </span>
            <span className="ml-auto flex min-w-0 items-center">
              <WorktreeCommandButtons worktree={worktree} />
            </span>
          </div>
        </div>
      </foreignObject>
      {empty && (
        <foreignObject x={rect.x} y={rect.y + CLUSTER_HEAD} width={rect.w} height={rect.h - CLUSTER_HEAD}>
          <p className="px-4 text-[12px] text-canvas-worktree-soft">열린 세션이 없어요</p>
        </foreignObject>
      )}
      {flowMenu &&
        createPortal(
          // Portaled to <body> so the menu is not clipped by the SVG; React events still bubble through the portal, so the canvas never sees them.
          <div onPointerDown={stopPropagation} onClick={stopPropagation}>
            <ContextMenu at={flowMenu} label="연결된 flow 문서" onClose={() => setFlowMenu(null)} widthClass="w-56">
              {flowDocs.map((doc) => (
                <MenuItem
                  key={doc.target}
                  onSelect={() => {
                    setFlowMenu(null);
                    onOpenDoc(doc.target);
                  }}
                >
                  {doc.label}
                </MenuItem>
              ))}
            </ContextMenu>
          </div>,
          document.body,
        )}
    </g>
  );
}

interface AreaFrameProps {
  rect: Rect;
  area: SessionArea;
  /** Sessions in it, shown or folded away. */
  count: number;
  renaming: boolean;
  onToggle: () => void;
  onRename: (name: string | null) => void;
}

/**
 * A named area inside a worktree frame. Its sessions are laid out inside it; dragging its header moves
 * the whole worktree. The arrow folds it, double-clicking the name renames it.
 */
export function AreaFrame({ rect, area, count, renaming, onToggle, onRename }: AreaFrameProps) {
  const [editing, setEditing] = useState(false);
  const typing = editing || renaming;
  // Enter or Escape already settled it; a blur from the input leaving the page must not rename again.
  const settled = useRef(false);
  const finish = (value: string | null) => {
    if (settled.current) return;
    settled.current = true;
    setEditing(false);
    onRename(value === null ? null : value.trim() || null);
  };
  return (
    <g>
      <rect data-area={area.id} x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={10} strokeWidth={1.3} className="fill-focus/5 stroke-focus/50" />
      <foreignObject x={rect.x} y={rect.y} width={rect.w} height={AREA_HEAD}>
        <div data-drag="area" data-id={area.id} className="flex h-full cursor-grab items-center gap-1.5 px-2.5 text-[12px] leading-none select-none active:cursor-grabbing">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!area.collapsed}
            title={area.collapsed ? "펼치기" : "접기"}
            className="flex size-5 shrink-0 items-center justify-center rounded text-[10px] text-focus hover:bg-focus/15"
          >
            {area.collapsed ? "▸" : "▾"}
          </button>
          {typing ? (
            <input
              autoFocus
              aria-label="영역 이름"
              defaultValue={area.name}
              onFocus={(event: React.FocusEvent<HTMLInputElement>) => {
                settled.current = false;
                event.currentTarget.select();
              }}
              onBlur={(event: React.FocusEvent<HTMLInputElement>) => finish(event.target.value)}
              onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
                if (event.key === "Enter") finish(event.currentTarget.value);
                if (event.key === "Escape") finish(null);
              }}
              className="min-w-0 flex-1 rounded-[4px] bg-bg px-1 py-0.5 font-bold text-focus outline-none"
            />
          ) : (
            <span onDoubleClick={() => setEditing(true)} title="두 번 눌러 이름 바꾸기" className="truncate font-bold text-focus">
              {area.name}
            </span>
          )}
          <span className="shrink-0 text-muted">{count}</span>
        </div>
      </foreignObject>
    </g>
  );
}

interface ProjectFrameProps {
  repo: string;
  rect: Rect;
  /** Sessions in this project's worktrees. */
  agents: AgentCard[];
  worktrees: number;
  onOpen?: () => void;
  /** How wide the header is with nothing cut off, whenever that changes. */
  onMeasureHead?: (width: number) => void;
}

/** A project on the all-projects canvas, wrapped around its worktree frames; dragging its header moves all of them. */
export function ProjectFrame({ repo, rect, agents, worktrees, onOpen, onMeasureHead }: ProjectFrameProps) {
  const { restOf } = useRestOverrides();
  const { leftRef, rightRef } = useHeadWidth(PROJECT_HEAD_SPARE, onMeasureHead);
  const states = agents.map((agent) => displayStateOf(agent, restOf));
  const myTurn = states.filter((state) => state === "done" || state === "blocked" || state === "waiting").length;
  const working = states.filter((state) => state === "working").length;
  const terminals = agents.filter((agent) => agent.agentType === "shell").length;
  return (
    <g data-color-key={colorKey({ scope: "project", id: repo })}>
      <rect data-project={repo} x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={22} strokeWidth={1.5} className="fill-canvas-project-fill stroke-canvas-project-line" />
      <foreignObject x={rect.x} y={rect.y} width={rect.w} height={PROJECT_HEAD}>
        <div data-drag="project" data-id={repo} className="flex h-full cursor-grab items-center gap-2.5 px-5 text-[12px] leading-none text-canvas-project-ink select-none active:cursor-grabbing">
          <div ref={leftRef} className="flex shrink-0 items-center gap-2.5">
            <span className="text-[10px] font-semibold tracking-[0.08em] text-canvas-project-soft">{repo ? "PROJECT" : "SIA"}</span>
            <span className="text-[16px] font-bold whitespace-nowrap">{repo || "시아"}</span>
            <span className="whitespace-nowrap text-canvas-project-soft">
              {agents.length === 0 ? "세션 없음" : `${worktrees > 0 ? `워크트리 ${worktrees} · ` : ""}세션 ${agents.filter((agent) => agent.agentType !== "shell").length}`}
              {terminals > 0 && ` · 터미널 ${terminals}`}
              {myTurn > 0 && <span className="font-semibold text-ask"> · 내 차례 {myTurn}</span>}
              {working > 0 && <span className="font-semibold text-now"> · 작업 중 {working}</span>}
            </span>
          </div>
          <div ref={rightRef} className="ml-auto flex shrink-0 items-center">
            {onOpen && (
              <button
                type="button"
                onClick={onOpen}
                title={`${repo} 프로젝트 캔버스 열기`}
                className="shrink-0 rounded-md px-2 py-1 font-semibold shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint"
              >
                들어가기 →
              </button>
            )}
          </div>
        </div>
      </foreignObject>
    </g>
  );
}

const CORNER = 14;

interface ResizeCornerProps {
  id: string;
  rect: Rect;
  label: string;
}

/**
 * The bottom-right handle that resizes a box or a frame; the canvas reads `data-resize` on pointer
 * down. Its grip shows while the pointer is over the surrounding `group/box`.
 */
export function ResizeCorner({ id, rect, label }: ResizeCornerProps) {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  return (
    <g data-resize={id} className="group/corner cursor-nwse-resize">
      <title>{`${label} · 두 번 누르면 원래 크기`}</title>
      <rect x={right - CORNER} y={bottom - CORNER} width={CORNER + 4} height={CORNER + 4} className="fill-transparent" />
      <path
        d={`M ${right - 3} ${bottom - 10} L ${right - 10} ${bottom - 3} M ${right - 3} ${bottom - 5.5} L ${right - 5.5} ${bottom - 3}`}
        strokeWidth={1.5}
        strokeLinecap="round"
        className="stroke-muted opacity-0 transition-opacity group-hover/box:opacity-100 group-hover/corner:stroke-fg"
      />
    </g>
  );
}
