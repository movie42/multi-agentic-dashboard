"use client";

import { useEffect, useState } from "react";
import type { WorktreeSummary } from "@/common/board/types";
import { ConductorLauncher } from "@/client/features/conduct-sessions";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import type { CanvasScope } from "../model/useCanvasState";

const POPOVER = "absolute bottom-full mb-2 flex flex-col gap-1 rounded-[12px] bg-bg p-2 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]";
const ITEM =
  "flex items-center justify-between gap-4 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] font-semibold whitespace-nowrap hover:bg-tint aria-checked:bg-fg aria-checked:text-bg";
const KEY = "text-[11px] font-normal opacity-60";
const BUTTON = "rounded-[8px] px-2 py-1.5 text-[12px] whitespace-nowrap font-semibold text-muted hover:bg-tint aria-expanded:bg-tint aria-expanded:text-fg";

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

interface SiaButtonProps {
  scope: CanvasScope;
  worktrees: WorktreeSummary[];
}

/** 시아 in the toolbar's agent group: starts a conductor over this project, or over the app outside every project. */
export function SiaButton({ scope, worktrees }: SiaButtonProps) {
  const [open, setOpen] = useState(false);
  const home = worktrees.find((worktree) => worktree.isMain) ?? worktrees[0] ?? null;
  const repo = scope.kind === "project" ? scope.repo : null;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="시아"
        onClick={() => setOpen((value) => !value)}
        title="시아 · 지휘자를 시작해요"
        className={`${BUTTON} flex items-center [&>svg]:size-4`}
      >
        {ACTION_ICONS.conductor}
      </button>
      {open && (
        <div role="dialog" aria-label="시아 시작" className={`${POPOVER} left-0 w-[min(440px,80vw)] p-3`}>
          {repo === null ? (
            <ConductorLauncher worktreePath={null} scope="app" scopeName="프로젝트 밖에서 실행" onClose={() => setOpen(false)} />
          ) : home ? (
            <ConductorLauncher worktreePath={home.path} scope="project" scopeName={repo} onClose={() => setOpen(false)} />
          ) : null}
        </div>
      )}
    </div>
  );
}

interface ViewMenuProps {
  showAllLinks: boolean;
  showWorktreeLines: boolean;
  onToggleRules: () => void;
  onToggleWorktreeLines: () => void;
  onTidy: () => void;
}

/** 보기: the project's lines and the git lines between worktrees; R and L keep working from the keyboard. */
export function ViewMenu({ showAllLinks, showWorktreeLines, onToggleRules, onToggleWorktreeLines, onTidy }: ViewMenuProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Keys typed while a card in the side panel has focus belong to the card (R = quick reply).
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest("aside")) return;
      const key = event.key.toLowerCase();
      if (key === "r") onToggleRules();
      else if (key === "l") onTidy();
      else if (key === "escape") setOpen(false);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="relative">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={BUTTON}>
        보기
      </button>
      {open && (
        <div role="menu" aria-label="보기" className={`${POPOVER} right-0`}>
          <button type="button" role="menuitemcheckbox" aria-checked={showAllLinks} onClick={onToggleRules} className={ITEM}>
            규칙 <span className={KEY}>R</span>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={showWorktreeLines}
           
            onClick={onToggleWorktreeLines}
            title="갈라진 워크트리 · 같은 파일을 고치는 워크트리 사이 선 (git에서 계산)"
            className={ITEM}
          >
            워크트리 관계
          </button>
        </div>
      )}
    </div>
  );
}
