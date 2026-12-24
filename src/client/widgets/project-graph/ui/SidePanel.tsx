"use client";

import { useState } from "react";
import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard } from "@/common/board/types";
import { openSessionWindow } from "@/client/entities/agent";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { SKETCH_LABEL_LIMIT } from "@/common/sketch/schema";
import type { TemplateRun } from "@/common/templates/types";
import { arrowIdOf, runOfNode, type GraphEdge, type ProjectGraph } from "../model/graph";
import { EDGE_STYLE, SCREEN_LINE_LABEL } from "./GraphEdges";
import { nodeTitle } from "./NodeBox";
import { openTerminalFrom } from "./terminalAction";
import { RouteEditor } from "./RouteEditor";
import { RunPanel } from "./RunPanel";
import { appendDictation, DictationButton } from "@/client/shared/ui/DictationButton";

const LINK_TEXT = { delegate: "맡김", report: "끝나면 보고", next: "끝나면 다음", watch: "터미널 연결" } as const;

const PILL =
  "shrink-0 rounded-full px-2.5 py-1 text-[11px] leading-none font-semibold shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint";

interface ConnectionListProps {
  graph: ProjectGraph;
  edges: GraphEdge[];
  /** The session the list is read from; without one every line shows both ends. */
  focusId: string | null;
  /** Open each line's text editor right away, for the view of one chosen line. */
  editing?: boolean;
  onAction: (action: ActionRequest) => Promise<boolean | void>;
  onCutArrow?: (arrowId: string) => void;
  onNameArrow?: (arrowId: string, name: string) => void;
  /** Hands the work written on a simulator's line to its session; false when it did not go out. */
  onSendScreenTask?: (arrowId: string, task: string) => Promise<boolean>;
}

interface LinkPromptProps {
  prompt: string | null;
  /** What the line does with the text; `screen` is a simulator's line. */
  use: "delegate" | "next" | "screen";
  startOpen: boolean;
  /** false keeps the written text open. */
  onSave: (draft: string) => Promise<boolean | void>;
}

const PROMPT_HINT = {
  delegate: "아직 전달 전이면 고친 내용으로 바꾸고, 이미 전달됐으면 고친 내용을 이어서 보내요. 맡은 세션이 일하는 중이면 그 턴이 끝난 뒤 들어가요.",
  next: "다음에 앞 세션이 턴을 마칠 때부터 고친 말을 보내요.",
  screen: "누르면 이 세션에 바로 보내요. 이 시뮬레이터에서 보내는 코멘트와 캡처에도 맡긴 일이 함께 들어가요.",
} as const;

/** What a delegate or simulator's line handed over, or what a next line will send; editable in place. */
function LinkPrompt({ prompt, use, startOpen, onSave }: LinkPromptProps) {
  const [draft, setDraft] = useState<string | null>(startOpen ? (prompt ?? "") : null);
  const [saving, setSaving] = useState(false);
  const delegate = use !== "next";
  const empty = delegate ? "맡긴 내용이 없어요." : "비어 있어요 · 앞 세션의 마지막 답만 보내요.";
  const saveLabel = { delegate: "고쳐서 다시 보내기", next: "저장", screen: prompt ? "다시 보내기" : "맡기기" }[use];
  // A simulator's line keeps its work when its end moves, so the same words can go to the new session.
  const unchanged = use !== "screen" && draft === (prompt ?? "");

  const save = async () => {
    if (draft === null) return;
    setSaving(true);
    try {
      const sent = await onSave(draft);
      if (sent !== false) setDraft(null);
    } finally {
      setSaving(false);
    }
  };

  if (draft === null) {
    return (
      <div className="flex items-start gap-2 pl-1">
        <p className={`line-clamp-3 min-w-0 flex-1 text-[12px] whitespace-pre-wrap ${prompt ? "text-fg" : "text-muted"}`}>{prompt ?? empty}</p>
        <button type="button" onClick={() => setDraft(prompt ?? "")} className={PILL}>
          고치기
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 pl-1">
      <div className="flex items-end gap-1.5">
        <textarea
          rows={4}
          autoFocus={!startOpen}
          value={draft}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value)}
          placeholder={delegate ? "무엇을 맡길까요?" : "뒤 세션에 보낼 말 · 비우면 앞 세션의 마지막 답을 넣어요"}
          className="min-w-0 flex-1 resize-y rounded-[8px] bg-tint px-2.5 py-2 text-[13px] outline-none placeholder:text-muted"
        />
        <DictationButton onText={(text) => setDraft(appendDictation(draft, text))} />
      </div>
      <p className="text-[11px] text-muted">
        {PROMPT_HINT[use]}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving || (delegate && !draft.trim()) || unchanged}
          onClick={() => void save()}
          className="rounded-full bg-fg px-3.5 py-1 text-[12px] leading-5 font-semibold text-bg hover:opacity-85 disabled:opacity-30"
        >
          {saveLabel}
        </button>
        <button type="button" onClick={() => setDraft(null)} className={PILL}>
          취소
        </button>
      </div>
    </div>
  );
}

/** Lines between sessions with what can be done to each: resume a stopped line, unlink. */
export function ConnectionList({ graph, edges, focusId, editing = false, onAction, onCutArrow, onNameArrow, onSendScreenTask }: ConnectionListProps) {
  const name = (id: string) => {
    if (graph.sia && id === graph.sia.id) return "시아";
    const agent = graph.nodes.get(id)?.agent;
    return agent ? `${nodeTitle(agent)} · ${agent.worktreeName}` : id;
  };
  if (edges.length === 0) {
    return <p className="text-[13px] text-muted">이어진 세션이 없어요. 도구 막대의 &lsquo;잇기&rsquo;로 상자끼리 이을 수 있어요.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {edges.map((edge) => {
        const { screen } = edge;
        if (screen) {
          return (
            <li key={edge.id} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-[13px]">
                <span className={`shrink-0 font-semibold ${EDGE_STYLE.delegate.pill}`}>{SCREEN_LINE_LABEL}</span>
                <span className="min-w-0 flex-1 truncate">{focusId === null ? `${screen.device} → ${name(edge.to)}` : `← ${screen.device}`}</span>
                <button type="button" onClick={() => onCutArrow?.(screen.arrowId)} className={`${PILL} text-accent`}>
                  끊기
                </button>
              </div>
              {screen.takesTask ? (
                <LinkPrompt prompt={edge.prompt} use="screen" startOpen={editing} onSave={async (draft) => (await onSendScreenTask?.(screen.arrowId, draft)) ?? false} />
              ) : (
                <p className="pl-1 text-[12px] text-muted">터미널이나 잠든 시아에게는 맡길 수 없어요. 선 끝을 세션으로 끌어 주세요.</p>
              )}
            </li>
          );
        }
        const { flow } = edge;
        if (flow) {
          const [from, to] = [flow.fromSession, flow.toSession].map((id) => (id ? name(id) : "시작 전 에이전트"));
          return (
            <li key={edge.id} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-[13px]">
                <span className={`shrink-0 font-semibold ${EDGE_STYLE.next.pill}`}>{LINK_TEXT.next}</span>
                <span className="min-w-0 flex-1 truncate">{focusId === null ? `${from} → ${to}` : flow.fromSession === focusId ? `→ ${to}` : `← ${from}`}</span>
                <button type="button" onClick={() => onCutArrow?.(flow.arrowId)} className={`${PILL} text-accent`}>
                  끊기
                </button>
              </div>
              <p className="pl-1 text-[12px] text-muted">앞 에이전트가 턴을 마치면 마지막 답을 뒤 에이전트에게 넘겨요. 앞이 판단 에이전트면 적은 이름으로 갈래를 골라요.</p>
              <input
                key={flow.arrowId}
                aria-label="갈래 이름"
                placeholder="이름 (판단 갈래)"
                defaultValue={flow.name ?? ""}
                maxLength={SKETCH_LABEL_LIMIT}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const typed = event.target.value.trim();
                  if (typed !== (flow.name ?? "")) onNameArrow?.(flow.arrowId, typed);
                }}
                className="rounded-[8px] bg-tint px-2.5 py-1.5 text-[13px] outline-none placeholder:text-muted"
              />
            </li>
          );
        }
        const kind = edge.kind === "delegate" || edge.kind === "report" || edge.kind === "next" || edge.kind === "watch" ? edge.kind : null;
        if (!kind || !edge.linkId) return null;
        const linkId = edge.linkId;
        const outgoing = edge.from === focusId;
        const text =
          focusId === null ? `${name(edge.from)} → ${name(edge.to)}` : outgoing ? `→ ${name(edge.to)}` : `← ${name(edge.from)}`;
        return (
          <li key={edge.id} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-[13px]">
              <span className={`shrink-0 font-semibold ${edge.paused ? "text-accent" : EDGE_STYLE[kind].pill}`}>
                {LINK_TEXT[kind]}
                {edge.paused && " · 멈춤"}
              </span>
              <span className="min-w-0 flex-1 truncate">{text}</span>
              {edge.paused && (
                <button type="button" onClick={() => void onAction({ type: "resume-link", linkId })} className={PILL}>
                  다시 켜기
                </button>
              )}
              <button type="button" onClick={() => void onAction({ type: "unlink-sessions", linkId })} className={`${PILL} text-accent`}>
                끊기
              </button>
            </div>
            {(kind === "delegate" || kind === "next") && (
              <LinkPrompt
                prompt={edge.prompt}
                use={kind}
                startOpen={editing}
                onSave={(draft) => onAction({ type: "edit-link", linkId, prompt: draft.trim() ? draft : null })}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export type PanelView =
  | { kind: "empty" }
  | { kind: "agent"; agent: AgentCard }
  | { kind: "many"; count: number }
  | { kind: "edge"; edge: GraphEdge }
  | { kind: "run"; run: TemplateRun; cardKey: string }
  | { kind: "all" };

interface SidePanelProps {
  graph: ProjectGraph;
  view: PanelView;
  renderCard: (agent: AgentCard) => React.ReactNode;
  onAction: (action: ActionRequest) => Promise<boolean | void>;
  onOpenWorktree: (worktreeId: string) => void;
  onEditRun: (run: TemplateRun) => void;
  onCutArrow: (arrowId: string) => void;
  onNameArrow: (arrowId: string, name: string) => void;
  onSendScreenTask: (arrowId: string, task: string) => Promise<boolean>;
  /** Who opened the session and the cards it works on, under its card. */
  originOf?: (agent: AgentCard) => React.ReactNode;
}

const HEADING = "text-[11px] font-semibold tracking-[0.08em] text-muted";
const FOOT_BUTTON =
  "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint hover:text-fg";

/** Answer the selected session in place, see its lines, one line, or every line of the project. */
export function SidePanel({ graph, view, renderCard, onAction, onOpenWorktree, onEditRun, onCutArrow, onNameArrow, onSendScreenTask, originOf }: SidePanelProps) {
  const links = graph.edges.filter((edge) => edge.linkId !== null || arrowIdOf(edge));
  const routeEdge = view.kind === "edge" ? view.edge.route : undefined;
  const routeRun = routeEdge ? graph.runs.find((run) => run.id === routeEdge.runId) : undefined;
  const agent = view.kind === "agent" ? view.agent : null;
  const agentRun = agent ? runOfNode(graph.runs, agent.id) : null;
  const agentLinks = agent ? links.filter((edge) => [edge.from, edge.to, edge.flow?.fromSession, edge.flow?.toSession].includes(agent.id)) : [];
  return (
    <div data-scroll className="flex h-full flex-col">
      <div className={`min-h-0 flex-1 overflow-y-auto ${agent ? "" : "px-5 pt-4 pb-4"}`}>
        {view.kind === "all" && (
          <section className="flex flex-col gap-3">
            <p className={HEADING}>이 프로젝트의 연결 · 규칙</p>
            <p className="text-[12px] text-muted">끝나면 보고 · 끝나면 다음 선은 세션이 한 턴을 마칠 때 데몬이 실행해요. 같은 두 세션 사이를 세 번 오가면 멈춰요.</p>
            <ConnectionList graph={graph} edges={links} focusId={null} onAction={onAction} onCutArrow={onCutArrow} onNameArrow={onNameArrow} onSendScreenTask={onSendScreenTask} />
          </section>
        )}
        {routeEdge && routeRun && <RouteEditor key={`${routeRun.id}:${routeEdge.routeId}`} run={routeRun} routeId={routeEdge.routeId} onEditRun={onEditRun} />}
        {view.kind === "edge" && !routeEdge && (
          <section className="flex flex-col gap-3">
            <p className={HEADING}>고른 연결</p>
            <ConnectionList key={view.edge.id} graph={graph} edges={[view.edge]} focusId={null} editing onAction={onAction} onCutArrow={onCutArrow} onNameArrow={onNameArrow} onSendScreenTask={onSendScreenTask} />
          </section>
        )}
        {view.kind === "many" && (
          <p className="pt-10 text-center text-[14px] text-muted">
            상자 {view.count}개를 골랐어요.
            <br />
            한 워크트리 안의 세션이면 ⌘G로 새 영역으로 묶을 수 있어요.
          </p>
        )}
        {view.kind === "run" && <RunPanel key={view.run.id} run={view.run} focusKey={view.cardKey} onEdit={onEditRun} />}
        {view.kind === "empty" && <p className="pt-10 text-center text-[14px] text-muted">상자를 누르면 여기서 답할 수 있어요.</p>}
        {agent && (
          <div className="flex min-h-full flex-col">
            {renderCard(agent)}
            {originOf?.(agent)}
            {agentRun && (
              <div className="border-t border-hair px-4 pt-4 pb-4">
                <RunPanel
                  key={agentRun.id}
                  run={agentRun}
                  focusKey={Object.entries(agentRun.sessions).find(([, id]) => id === agent.id)?.[0] ?? null}
                  onEdit={onEditRun}
                />
              </div>
            )}
            {agentLinks.length > 0 && (
              <section className="flex flex-col gap-2 border-t border-hair px-4 pt-4 pb-4">
                <p className={HEADING}>연결</p>
                <ConnectionList graph={graph} edges={agentLinks} focusId={agent.id} onAction={onAction} onCutArrow={onCutArrow} onNameArrow={onNameArrow} onSendScreenTask={onSendScreenTask} />
              </section>
            )}
          </div>
        )}
      </div>
      {agent && (
        <div className="flex justify-end gap-1.5 border-t border-hair px-4 py-2">
          <button type="button" onClick={() => openSessionWindow(agent.id)} title="이 세션을 따로 떠 있는 창으로 열어요" className={FOOT_BUTTON}>
            {ACTION_ICONS.newWindow}
            새 창
          </button>
          <button type="button" onClick={() => onOpenWorktree(agent.worktreeId)} className={FOOT_BUTTON}>
            {ACTION_ICONS.worktree}
            워크트리 열기
          </button>
          <button
            type="button"
            onClick={() => void onAction(openTerminalFrom(agent))}
            title="이 세션의 워크트리에 셸 터미널을 열고, 이 세션과 선으로 이어요"
            className={FOOT_BUTTON}
          >
            {ACTION_ICONS.terminal}
            셸 터미널
          </button>
          <button
            type="button"
            onClick={() => void onAction({ type: "launch-agent", worktreePath: agent.worktreePath, prompt: "" })}
            className={FOOT_BUTTON}
          >
            {ACTION_ICONS.session}
            새 세션
          </button>
        </div>
      )}
    </div>
  );
}
