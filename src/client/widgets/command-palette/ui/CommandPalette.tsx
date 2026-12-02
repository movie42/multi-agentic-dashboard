"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentCard, BoardSnapshot, WorktreeSummary } from "@/common/board/types";
import { AttentionCounts, AttentionDot, openedBy, openedByLabel, shellStatusOf, StateBadge, type AttentionTally } from "@/client/entities/agent";
import { requestCommandManage, requestCommandRun, useAllProjectCommands } from "@/client/entities/project-commands";
import { openAncestors } from "@/client/shared/lib/openAncestors";
import { useCloseLayer } from "@/client/shared/lib/closeLayers";
import { closePalette, openPalette, usePaletteOpen } from "../model/paletteStore";

/** A screen of the app the quick menu moves to, with the sessions it counts. */
export interface PalettePage {
  key: string;
  label: string;
  /** A short highlighted note after the name, such as how many projects are in focus. */
  note?: string;
  active: boolean;
  counts: AttentionTally;
  run: () => void;
  /** Opens the screen alone in its own window; only some screens can. */
  openWindow?: () => void;
}

type PaletteItem =
  | { kind: "page"; key: string; label: string; hint: string; page: PalettePage; run: () => void }
  | { kind: "nav"; key: string; label: string; hint: string; run: () => void }
  | { kind: "project"; key: string; label: string; hint: string; run: () => void }
  | { kind: "worktree"; key: string; label: string; hint: string; run: () => void }
  | { kind: "command"; key: string; label: string; hint: string; run: () => void }
  | { kind: "terminal"; key: string; label: string; hint: string; run: () => void }
  | { kind: "launch"; key: string; label: string; hint: string; run: () => void }
  | { kind: "agent"; key: string; label: string; hint: string; agent: AgentCard; run: () => void };

const KIND_LABEL: Record<PaletteItem["kind"], string> = {
  page: "화면",
  nav: "이동",
  project: "프로젝트",
  worktree: "worktree",
  command: "명령",
  terminal: "터미널",
  launch: "새로 열기",
  agent: "에이전트",
};

const MAX_ITEMS = 40;

interface CommandPaletteProps {
  board: BoardSnapshot;
  /** The screens listed first: 전체, 지난 세션, 할일, sia, 변경. */
  pages: PalettePage[];
  onSelectRepo: (repo: string | null) => void;
  onSelectWorktree: (repo: string, worktreeId: string) => void;
  /** The worktree in view; its 터미널 열기 comes first. */
  currentWorktreeId?: string | null;
  onOpenTerminal?: (worktree: WorktreeSummary) => void;
  onNewSession?: (worktree: WorktreeSummary) => void;
  /** An open terminal picked: shown on the canvas with its panel tab. */
  onFocusSession?: (agent: AgentCard) => void;
}

function focusCard(agentId: string, attempts = 20) {
  const card = document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(agentId)}"]`);
  if (card) {
    openAncestors(card);
    card.focus();
    card.scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }
  if (attempts > 0) requestAnimationFrame(() => focusCard(agentId, attempts - 1));
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function CommandPalette(props: CommandPaletteProps) {
  const open = usePaletteOpen();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const commandK = event.metaKey && event.code === "KeyK";
      const slash = event.code === "Slash" && !event.metaKey && !event.ctrlKey && !event.altKey && !isTyping(event.target);
      if (!commandK && !slash) return;
      event.preventDefault();
      openPalette();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return open ? <PaletteDialog {...props} /> : null;
}

/** The open palette; it mounts fresh on every open, so the search starts empty. */
function PaletteDialog({ board, pages, onSelectRepo, onSelectWorktree, currentWorktreeId = null, onOpenTerminal, onNewSession, onFocusSession }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useCloseLayer(true, closePalette);
  const commandsByProject = useAllProjectCommands();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const close = closePalette;
  const searching = query.trim().length > 0;
  const items: PaletteItem[] = [
    ...pages.map((page) => ({ kind: "page" as const, key: `page:${page.key}`, label: page.label, hint: page.active ? "지금 보는 화면" : "", page, run: page.run })),
    ...(searching
      ? pages.flatMap((page) =>
          page.openWindow ? [{ kind: "nav" as const, key: `window:${page.key}`, label: `${page.label} 새 창에서 열기`, hint: `${page.label}만 보이는 창으로 따로 띄워요`, run: page.openWindow }] : [],
        )
      : []),
    ...board.agents
      .filter((agent) => agent.agentType === "shell")
      .map((agent) => ({
        kind: "terminal" as const,
        key: `shell:${agent.id}`,
        label: agent.shell?.running?.command ?? shellStatusOf(agent)?.command ?? agent.title ?? "터미널",
        hint: [agent.repo, agent.worktreeName, openedByLabel(openedBy(agent, board.agents).kind)].filter(Boolean).join(" · "),
        run: () => (onFocusSession ? onFocusSession(agent) : onSelectWorktree(agent.repo, agent.worktreeId)),
      })),
    ...(searching
      ? [...board.worktrees]
          .sort((a, b) => Number(b.worktreeId === currentWorktreeId) - Number(a.worktreeId === currentWorktreeId))
          .flatMap((worktree) => [
            ...(onOpenTerminal
              ? [{ kind: "terminal" as const, key: `open-terminal:${worktree.worktreeId}`, label: `${worktree.name} · 터미널 열기`, hint: [worktree.repo, worktree.branch].filter(Boolean).join(" · "), run: () => onOpenTerminal(worktree) }]
              : []),
            ...(onNewSession
              ? [{ kind: "launch" as const, key: `new-session:${worktree.worktreeId}`, label: `${worktree.name} · 새 세션`, hint: [worktree.repo, worktree.branch].filter(Boolean).join(" · "), run: () => onNewSession(worktree) }]
              : []),
          ])
      : []),
    ...board.agents.filter((agent) => agent.agentType !== "shell").map((agent) => ({
      kind: "agent" as const,
      key: `agent:${agent.id}`,
      label: agent.prompt?.replace(/\s+/g, " ") ?? agent.title ?? "(요청 없음)",
      hint: [agent.repo, agent.worktreeName, agent.branch, agent.lastMessage?.replace(/\s+/g, " ")].filter(Boolean).join(" · "),
      agent,
      run: () => {
        onSelectWorktree(agent.repo, agent.worktreeId);
        focusCard(agent.id);
      },
    })),
    ...board.projects.map((project) => ({
      kind: "project" as const,
      key: `project:${project.repo}`,
      label: project.repo,
      hint: `worktree ${board.worktrees.filter((worktree) => worktree.repo === project.repo).length}개`,
      run: () => onSelectRepo(project.repo),
    })),
    ...board.worktrees.map((worktree) => ({
      kind: "worktree" as const,
      key: `worktree:${worktree.worktreeId}`,
      label: worktree.name,
      hint: [worktree.repo, worktree.branch, ...worktree.flowTasks.map((task) => `${task.taskId} ${task.title}`)].filter(Boolean).join(" · "),
      run: () => onSelectWorktree(worktree.repo, worktree.worktreeId),
    })),
    ...board.worktrees.flatMap((worktree) =>
      (commandsByProject.get(worktree.projectPath) ?? []).map((command) => ({
        kind: "command" as const,
        key: `command:${worktree.worktreeId}:${command.name}`,
        label: `${worktree.name} · ${command.name} 실행`,
        hint: [worktree.repo, worktree.branch, command.command].filter(Boolean).join(" · "),
        run: () => requestCommandRun(worktree, command),
      })),
    ),
    ...board.projects.flatMap((project) => {
      const projectWorktrees = board.worktrees.filter((worktree) => worktree.repo === project.repo);
      const home = projectWorktrees.find((worktree) => worktree.isMain) ?? projectWorktrees[0];
      if (!home) return [];
      const registered = (commandsByProject.get(home.projectPath) ?? []).length > 0;
      return [
        {
          kind: "command" as const,
          key: `command-manage:${project.repo}`,
          label: `${project.repo} 명령 ${registered ? "수정하기" : "등록하기"}`,
          hint: registered ? "에이전트에게 명령을 고쳐 달라고 해요" : "에이전트가 저장소를 읽고 버튼으로 둘 명령을 찾아요",
          run: () => requestCommandManage(home, registered ? "edit" : "register"),
        },
      ];
    }),
  ];

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = items
    .filter((item) => {
      const haystack = `${item.label} ${item.hint}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, MAX_ITEMS);
  const active = Math.min(cursor, Math.max(0, matches.length - 1));

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    close();
    item.run();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || (event.ctrlKey && event.code === "KeyN")) {
      event.preventDefault();
      setCursor((active + 1) % Math.max(1, matches.length));
    } else if (event.key === "ArrowUp" || (event.ctrlKey && event.code === "KeyP")) {
      event.preventDefault();
      setCursor((active - 1 + matches.length) % Math.max(1, matches.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(matches[active]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-fg/20 px-4 pt-[12vh]" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="퀵메뉴"
        className="flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden rounded-[14px] bg-bg shadow-[0_24px_64px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]"
        onMouseDown={(event: React.MouseEvent<HTMLDivElement>) => event.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="에이전트, 프로젝트, worktree, 브랜치, 작업, 요청, 답변 검색"
          className="border-b border-hair bg-transparent px-5 py-4 text-[16px] outline-none placeholder:text-muted"
        />
        <ul className="overflow-y-auto py-1.5">
          {matches.length === 0 && <li className="px-5 py-4 text-[14px] text-muted">찾은 게 없어요.</li>}
          {matches.map((item, index) => (
            <li key={item.key}>
              <button
                type="button"
                onMouseEnter={() => setCursor(index)}
                onClick={() => choose(item)}
                className={`flex w-full items-center gap-3 px-5 py-2.5 text-left ${index === active ? "bg-tint" : ""}`}
              >
                {item.kind === "agent" ? (
                  <StateBadge agent={item.agent} />
                ) : (
                  <span className="w-16 shrink-0 text-[11px] font-semibold text-muted">{KIND_LABEL[item.kind]}</span>
                )}
                {item.kind === "page" ? (
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <AttentionDot counts={item.page.counts} />
                    <span className="truncate text-[14px] font-semibold">{item.label}</span>
                    {item.page.note && <span className="text-[12px] font-semibold text-focus">{item.page.note}</span>}
                    {item.hint && <span className="text-[12px] text-muted">{item.hint}</span>}
                    <span className="ml-auto">
                      <AttentionCounts counts={item.page.counts} />
                    </span>
                  </span>
                ) : (
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[14px] font-semibold">{item.label}</span>
                    <span className="truncate text-[12px] text-muted">{item.hint}</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        <p className="border-t border-hair px-5 py-2 text-[11px] text-muted">
          ↑↓ 고르기 · Enter 이동 · esc 닫기 · 띄어쓰기로 여러 단어 함께 찾기
        </p>
      </div>
    </div>
  );
}
