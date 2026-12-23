"use client";

import { useEffect, useRef, useState } from "react";
import { findPlaces } from "../model/findPlaces";

interface FocusPickerProps {
  projects: { repo: string; worktrees: { worktreeId: string; name: string }[] }[];
  focusedRepos: string[];
  focusedWorktreeIds: string[];
  onToggleProject: (repo: string) => void;
  onToggleWorktree: (worktreeId: string) => void;
}

const ROW = "flex items-center gap-2 rounded-[8px] px-2 py-1.5 text-[13px] hover:bg-tint";

function PickerList({ projects, focusedRepos, focusedWorktreeIds, onToggleProject, onToggleWorktree }: FocusPickerProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const found = findPlaces(projects, query);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <>
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
        aria-label="프로젝트, 워크트리 찾기"
        placeholder="프로젝트, 워크트리 찾기"
        className="sticky top-0 z-10 mb-1 w-full shrink-0 rounded-[8px] bg-tint px-3 py-2 text-[13px] outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--faint)]"
      />
      {found.map((project) => (
        <div key={project.repo} className="flex flex-col">
          <label className={`${ROW} font-semibold`}>
            <input
              type="checkbox"
              aria-label={`${project.repo} 프로젝트 전체`}
              checked={focusedRepos.includes(project.repo)}
              onChange={() => onToggleProject(project.repo)}
            />
            {project.repo}
          </label>
          {project.worktrees.map((worktree) => (
            <label key={worktree.worktreeId} className={`${ROW} pl-7 text-muted`}>
              <input
                type="checkbox"
                aria-label={worktree.name}
                checked={focusedWorktreeIds.includes(worktree.worktreeId)}
                onChange={() => onToggleWorktree(worktree.worktreeId)}
              />
              {worktree.name}
            </label>
          ))}
        </div>
      ))}
      {found.length === 0 && <p className="px-2 py-1.5 text-[13px] text-muted">맞는 프로젝트가 없어요</p>}
    </>
  );
}

/** Picks the projects and worktrees the canvas narrows to; nothing checked shows everything. */
export function FocusPicker({ projects, focusedRepos, focusedWorktreeIds, onToggleProject, onToggleWorktree }: FocusPickerProps) {
  const [open, setOpen] = useState(false);
  const count = focusedRepos.length + focusedWorktreeIds.length;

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
        onClick={() => setOpen((value) => !value)}
        title="캔버스에 보일 프로젝트와 워크트리 고르기"
        className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] leading-none font-semibold whitespace-nowrap ${
          count > 0 ? "bg-focus text-bg hover:opacity-85" : "bg-tint text-muted hover:text-fg"
        }`}
      >
        {count > 0 ? `포커스 ${count}` : "포커스"}
      </button>
      {open && (
        <>
          <button type="button" aria-label="포커스 고르기 닫기" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div
            role="dialog"
            aria-label="포커스 고르기"
            className="absolute top-full left-0 z-50 mt-2 flex max-h-[60vh] w-72 flex-col gap-0.5 overflow-y-auto rounded-[12px] bg-bg p-2 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]"
          >
            <PickerList projects={projects} focusedRepos={focusedRepos} focusedWorktreeIds={focusedWorktreeIds} onToggleProject={onToggleProject} onToggleWorktree={onToggleWorktree} />
          </div>
        </>
      )}
    </div>
  );
}
