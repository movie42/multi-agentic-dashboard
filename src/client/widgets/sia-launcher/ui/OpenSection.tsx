"use client";

import { useEffect, useState } from "react";
import type { WorktreeSummary } from "@/common/board/types";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";

type OpenKind = "session" | "terminal" | "conductor";

interface OpenSectionProps {
  /** The worktrees a picker offers: the project's in view, otherwise every one. */
  worktrees: WorktreeSummary[];
  /** The worktree in view; null on screens without one, where the picker comes first. */
  target: WorktreeSummary | null;
  onNewSession: (worktree: WorktreeSummary) => void;
  onOpenTerminal: (worktree: WorktreeSummary) => void;
  onConductor: (worktree: WorktreeSummary) => void;
  /** Closes the menu once something was opened. */
  onDone: () => void;
}

const KINDS: { kind: OpenKind; label: string; key: string; code: string; icon: React.ReactNode }[] = [
  { kind: "session", label: "새 세션", key: "N", code: "KeyN", icon: ACTION_ICONS.session },
  { kind: "terminal", label: "터미널", key: "T", code: "KeyT", icon: ACTION_ICONS.terminal },
  { kind: "conductor", label: "지휘자", key: "C", code: "KeyC", icon: ACTION_ICONS.conductor },
];

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/** New session, terminal and conductor, opened in the worktree in view or in one picked first. */
export function OpenSection({ worktrees, target, onNewSession, onOpenTerminal, onConductor, onDone }: OpenSectionProps) {
  const [picking, setPicking] = useState<OpenKind | null>(null);
  const [query, setQuery] = useState("");

  const run = (kind: OpenKind, worktree: WorktreeSummary) => {
    ({ session: onNewSession, terminal: onOpenTerminal, conductor: onConductor })[kind](worktree);
    onDone();
  };
  const choose = (kind: OpenKind) => {
    if (target) run(kind, target);
    else setPicking(kind);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      const hit = KINDS.find((entry) => entry.code === event.code);
      if (!hit) return;
      event.preventDefault();
      choose(hit.kind);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = worktrees.filter((worktree) => terms.every((term) => `${worktree.repo} ${worktree.name} ${worktree.branch ?? ""}`.toLowerCase().includes(term)));

  return (
    <div className="flex flex-col">
      <p className="mt-2 px-2.5 text-[11px] font-semibold text-muted">
        열기
        {target && <span className="ml-1.5 font-normal">{target.name}</span>}
      </p>
      <div className="grid grid-cols-3 gap-1 p-1">
        {KINDS.map((entry) => (
          <button
            key={entry.kind}
            type="button"
            role="menuitem"
            onClick={() => choose(entry.kind)}
            className={`flex items-center justify-center gap-1.5 rounded-md px-1 py-2 text-[13px] font-semibold ${
              picking === entry.kind ? "bg-tint text-fg" : "shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint"
            }`}
          >
            <span className="text-muted">{entry.icon}</span>
            {entry.label}
            <kbd className="font-sans text-[10px] font-normal text-faint">{entry.key}</kbd>
          </button>
        ))}
      </div>
      {picking && (
        <div className="mx-1 mb-1 flex flex-col gap-1 rounded-md bg-tint p-1.5">
          <p className="px-1 text-[12px] font-semibold">어느 워크트리에서 열까요?</p>
          <input
            autoFocus
            value={query}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
            placeholder="프로젝트 · 워크트리 · 브랜치"
            className="rounded-md bg-bg px-2 py-1.5 text-[13px] outline-none placeholder:text-muted"
          />
          <div className="flex max-h-48 flex-col overflow-y-auto">
            {shown.length === 0 && <p className="px-2 py-1.5 text-[12px] text-muted">맞는 워크트리가 없어요.</p>}
            {shown.map((worktree) => (
              <button key={worktree.worktreeId} type="button" onClick={() => run(picking, worktree)} className="flex min-w-0 items-baseline gap-1.5 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-bg">
                <span className="shrink-0 text-muted">{worktree.repo}</span>
                <span className="truncate font-semibold">{worktree.name}</span>
                {worktree.branch && worktree.branch !== worktree.name && <span className="truncate font-mono text-[11px] text-muted">{worktree.branch}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
