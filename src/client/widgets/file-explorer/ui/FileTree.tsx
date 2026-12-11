"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { AgentCard } from "@/common/board/types";
import type { DirEntry } from "@/common/files/types";
import { dirListQueryOptions, FileIcon, FolderIcon } from "@/client/entities/files";
import { buildChangeTree, useFileExplorerStore, type ChangeNode, type GitDecorations } from "@/client/features/browse-files";
import type { MenuPoint } from "@/client/shared/ui/ContextMenu";
import { baseName, parentOf } from "@/client/shared/lib/paths";
import { GIT_TONE_TEXT } from "../lib/gitTone";
import { FileContextMenu } from "./FileContextMenu";

const NO_DIRS: readonly string[] = [];

export type TreeEdit = { kind: "new-file" | "new-dir"; parent: string } | { kind: "rename"; path: string };

interface FileTreeProps {
  root: string;
  /** The file shown in the active tab; highlighted and revealed in the tree. */
  activeFile: string | null;
  agents: readonly AgentCard[];
  git: GitDecorations;
  /** Paths `git status` lists, relative to the root; '변경만' builds its tree from them. */
  changedPaths: readonly string[];
  changesOnly: boolean;
  onChangesOnly: (value: boolean) => void;
  onOpen: (path: string, preview: boolean) => void;
  onOpenDiff: (path: string, preview: boolean) => void;
  onStage: (path: string, action: "stage" | "unstage") => void;
  /** Applies a create or rename typed in the tree; resolves false to keep the input open. */
  onCommitEdit: (edit: TreeEdit, name: string) => Promise<boolean>;
  onRemove: (path: string, isDir: boolean) => void;
  onAskFile: (path: string) => void;
}

interface MenuTarget {
  at: MenuPoint;
  path: string;
  isDir: boolean;
}

const ROW =
  "group flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-[3px] text-left text-[13px] outline-none hover:bg-tint focus-visible:ring-1 focus-visible:ring-now";

function rowsIn(container: HTMLElement | null): HTMLElement[] {
  return container ? Array.from(container.querySelectorAll<HTMLElement>("[data-tree-row]")) : [];
}

export function FileTree(props: FileTreeProps) {
  const { root, activeFile, agents, git, changedPaths, changesOnly, onChangesOnly, onOpen, onOpenDiff, onRemove } = props;
  const expanded = useFileExplorerStore((state) => state.expanded[root] ?? NO_DIRS);
  const { toggleDir, setExpanded, reveal, collapseAll } = useFileExplorerStore();
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [edit, setEdit] = useState<TreeEdit | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void useFileExplorerStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    if (!activeFile || !activeFile.startsWith(root + "/")) return;
    reveal(root, activeFile);
    const frame = requestAnimationFrame(() =>
      listRef.current?.querySelector(`[data-path="${CSS.escape(activeFile)}"]`)?.scrollIntoView({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [activeFile, root, reveal]);

  const startEdit = (next: TreeEdit) => {
    if (next.kind !== "rename" && next.parent !== root) setExpanded(root, next.parent, true);
    setEdit(next);
  };

  const row = {
    root,
    expanded,
    activeFile,
    git,
    edit,
    changesOnly,
    onToggle: (dir: string) => toggleDir(root, dir),
    onOpen: (path: string, preview: boolean) => (changesOnly && git.files.has(path) ? onOpenDiff(path, preview) : onOpen(path, preview)),
    onStage: props.onStage,
    onMenu: (event: React.MouseEvent<HTMLElement>, path: string, isDir: boolean) => {
      event.preventDefault();
      setMenu({ at: { x: event.clientX, y: event.clientY }, path, isDir });
    },
    onCommitEdit: async (name: string) => {
      if (!edit) return;
      if (!name.trim() || (edit.kind === "rename" && name === baseName(edit.path))) {
        setEdit(null);
        return;
      }
      if (await props.onCommitEdit(edit, name.trim())) setEdit(null);
    },
    onCancelEdit: () => setEdit(null),
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (edit) return;
    const rows = rowsIn(listRef.current);
    const current = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-tree-row]") : null;
    const index = current ? rows.indexOf(current) : -1;
    if (index === -1) return;
    const path = current?.dataset.path ?? "";
    const isDir = current?.dataset.kind === "dir";
    const isOpen = expanded.includes(path);
    const focusAt = (next: number) => rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "ArrowRight" && isDir) {
      if (isOpen) focusAt(index + 1);
      else setExpanded(root, path, true);
    } else if (event.key === "ArrowLeft") {
      if (isDir && isOpen) setExpanded(root, path, false);
      else rows.find((other) => other.dataset.path === parentOf(path))?.focus();
    } else if (event.key === "Enter" && !isDir) row.onOpen(path, false);
    else if (event.key === "F2") startEdit({ kind: "rename", path });
    else if (event.key === "Delete" || (event.metaKey && event.key === "Backspace")) onRemove(path, isDir);
    else return;
    event.preventDefault();
  };

  const toolButton = "rounded p-0.5 text-muted hover:bg-tint-2 hover:text-fg";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-hair px-2 py-1.5">
        <p className="min-w-0 flex-1 truncate px-1 text-[11px] font-semibold tracking-wide text-muted uppercase" title={root}>
          {baseName(root)}
        </p>
        <button type="button" title="새 파일" aria-label="새 파일" onClick={() => startEdit({ kind: "new-file", parent: root })} className={toolButton}>
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
            <path d="M9 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4M9 1.5l3.5 3.5M9 1.5V5h3.5m0 0v2.5M12 10v5m-2.5-2.5h5" />
          </svg>
        </button>
        <button type="button" title="새 폴더" aria-label="새 폴더" onClick={() => startEdit({ kind: "new-dir", parent: root })} className={toolButton}>
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
            <path d="M8 13.5H2.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1V8M12 10v5m-2.5-2.5h5" />
          </svg>
        </button>
        <button type="button" title="모두 접기" aria-label="모두 접기" onClick={() => collapseAll(root)} className={toolButton}>
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
            <path d="M4.5 2.5h9v9M2.5 4.5h9v9h-9zM5 9h4" />
          </svg>
        </button>
      </div>
      <label className="flex items-center gap-1.5 border-b border-hair px-3 py-1.5 text-[12px]">
        <input type="checkbox" checked={changesOnly} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChangesOnly(event.target.checked)} />
        <span>변경만</span>
        <span className="text-muted">{git.count}개</span>
      </label>
      <div ref={listRef} role="tree" aria-label="파일" onKeyDown={onKeyDown} className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5">
        {changesOnly ? (
          changedPaths.length === 0 ? (
            <p className="px-2 py-1 text-[12px] text-muted">커밋 안 한 변경이 없어요</p>
          ) : (
            <ChangeNodes nodes={buildChangeTree(root, changedPaths)} row={row} />
          )
        ) : (
          <>
            {edit && edit.kind !== "rename" && edit.parent === root && <EditRow edit={edit} row={row} />}
            <DirChildren dir={root} row={row} />
          </>
        )}
      </div>
      {menu && (
        <FileContextMenu
          at={menu.at}
          path={menu.path}
          isDir={menu.isDir}
          root={root}
          agents={agents}
          changed={git.files.has(menu.path)}
          onOpenDiff={() => onOpenDiff(menu.path, false)}
          onNewFile={() => startEdit({ kind: "new-file", parent: menu.isDir ? menu.path : parentOf(menu.path) })}
          onNewDir={() => startEdit({ kind: "new-dir", parent: menu.isDir ? menu.path : parentOf(menu.path) })}
          onRename={() => startEdit({ kind: "rename", path: menu.path })}
          onRemove={() => onRemove(menu.path, menu.isDir)}
          onAsk={() => props.onAskFile(menu.path)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

interface RowContext {
  root: string;
  expanded: readonly string[];
  activeFile: string | null;
  git: GitDecorations;
  edit: TreeEdit | null;
  changesOnly: boolean;
  onToggle: (dir: string) => void;
  onOpen: (path: string, preview: boolean) => void;
  onStage: (path: string, action: "stage" | "unstage") => void;
  onMenu: (event: React.MouseEvent<HTMLElement>, path: string, isDir: boolean) => void;
  onCommitEdit: (name: string) => Promise<void>;
  onCancelEdit: () => void;
}

interface DirChildrenProps {
  dir: string;
  row: RowContext;
}

function DirChildren({ dir, row }: DirChildrenProps) {
  const { data, error, isPending } = useQuery(dirListQueryOptions(dir));
  if (isPending) return <p className="px-2 py-1 text-[12px] text-muted">불러오는 중…</p>;
  if (error) return <p className="px-2 py-1 text-[12px] text-accent">{error.message}</p>;
  if (data.entries.length === 0) return <p className="px-2 py-1 text-[12px] text-muted">비어 있어요</p>;
  return (
    <ul role="group" className="flex flex-col">
      {data.entries.map((entry) => (
        <TreeItem key={entry.path} entry={entry} row={row} />
      ))}
    </ul>
  );
}

interface TreeItemProps {
  entry: DirEntry;
  row: RowContext;
}

function TreeItem({ entry, row }: TreeItemProps) {
  const isDir = entry.kind === "dir";
  const isOpen = isDir && row.expanded.includes(entry.path);
  if (row.edit?.kind === "rename" && row.edit.path === entry.path) return <EditRow edit={row.edit} row={row} />;
  return (
    <li role="none">
      <Row path={entry.path} name={entry.name} isDir={isDir} isOpen={isOpen} italic={entry.kind === "symlink"} row={row} />
      {isOpen && (
        <div className="ml-[13px] border-l border-hair pl-1">
          {row.edit && row.edit.kind !== "rename" && row.edit.parent === entry.path && <EditRow edit={row.edit} row={row} />}
          <DirChildren dir={entry.path} row={row} />
        </div>
      )}
    </li>
  );
}

interface ChangeNodesProps {
  nodes: readonly ChangeNode[];
  row: RowContext;
}

/** '변경만': folders always open, so every changed file is in view at once. */
function ChangeNodes({ nodes, row }: ChangeNodesProps) {
  return (
    <ul role="group" className="flex flex-col">
      {nodes.map((node) => (
        <li key={node.path} role="none">
          <Row path={node.path} name={node.name} isDir={node.kind === "dir"} isOpen italic={false} row={row} />
          {node.kind === "dir" && (
            <div className="ml-[13px] border-l border-hair pl-1">
              <ChangeNodes nodes={node.children} row={row} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

interface RowProps {
  path: string;
  name: string;
  isDir: boolean;
  isOpen: boolean;
  italic: boolean;
  row: RowContext;
}

function Row({ path, name, isDir, isOpen, italic, row }: RowProps) {
  const mark = isDir ? null : row.git.files.get(path);
  const dirChanged = isDir && row.git.dirs.has(path);
  const isActive = path === row.activeFile;
  return (
    <div className="group/row relative">
      <button
        type="button"
        role="treeitem"
        aria-expanded={isDir ? isOpen : undefined}
        aria-selected={isActive}
        data-tree-row
        data-path={path}
        data-kind={isDir ? "dir" : "file"}
        title={path}
        onClick={() => (isDir ? !row.changesOnly && row.onToggle(path) : row.onOpen(path, true))}
        onDoubleClick={() => !isDir && row.onOpen(path, false)}
        onContextMenu={(event: React.MouseEvent<HTMLButtonElement>) => row.onMenu(event, path, isDir)}
        className={`${ROW} ${isActive ? "bg-tint-2 font-semibold" : ""}`}
      >
        <span aria-hidden className={`w-3 shrink-0 text-[10px] text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}>
          {isDir ? "▸" : ""}
        </span>
        {isDir ? <FolderIcon open={isOpen} /> : <FileIcon name={name} />}
        <span className={`truncate ${italic ? "italic" : ""} ${mark ? GIT_TONE_TEXT[mark.tone] : ""} ${mark?.tone === "deleted" ? "line-through" : ""}`}>
          {name}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1 pl-1">
          {dirChanged && <span aria-label="변경 있음" className="size-1.5 rounded-full bg-ask" />}
          {mark && (
            <span title={mark.staged && mark.unstaged ? "일부 스테이지됨" : mark.staged ? "스테이지됨" : "스테이지 안 됨"} className={`w-3 text-center font-mono text-[11px] font-semibold ${GIT_TONE_TEXT[mark.tone]}`}>
              {mark.letter}
            </span>
          )}
        </span>
      </button>
      {mark && row.changesOnly && (
        <span className="absolute inset-y-0 right-[22px] flex items-center gap-0.5 rounded bg-tint opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
          {mark.unstaged && (
            <button type="button" title="스테이지" aria-label={`${name} 스테이지`} onClick={() => row.onStage(path, "stage")} className="rounded px-1 font-mono text-[13px] leading-none text-muted hover:bg-tint-2 hover:text-fg">
              +
            </button>
          )}
          {mark.staged && (
            <button type="button" title="스테이지 취소" aria-label={`${name} 스테이지 취소`} onClick={() => row.onStage(path, "unstage")} className="rounded px-1 font-mono text-[13px] leading-none text-muted hover:bg-tint-2 hover:text-fg">
              −
            </button>
          )}
        </span>
      )}
    </div>
  );
}

interface EditRowProps {
  edit: TreeEdit;
  row: RowContext;
}

function EditRow({ edit, row }: EditRowProps) {
  const [name, setName] = useState(edit.kind === "rename" ? baseName(edit.path) : "");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const dot = input.value.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  }, []);

  const commit = async () => {
    if (busy) return;
    setBusy(true);
    await row.onCommitEdit(name);
    setBusy(false);
  };

  return (
    <div className="flex items-center gap-1.5 px-1.5 py-[2px]">
      <span aria-hidden className="w-3 shrink-0" />
      {edit.kind === "new-dir" ? <FolderIcon open={false} /> : <FileIcon name={name || "file"} />}
      <input
        ref={inputRef}
        value={name}
        disabled={busy}
        aria-label={edit.kind === "rename" ? "새 이름" : edit.kind === "new-dir" ? "새 폴더 이름" : "새 파일 이름"}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            void commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            row.onCancelEdit();
          }
        }}
        onBlur={() => void commit()}
        className="min-w-0 flex-1 rounded bg-bg px-1 py-0 text-[13px] outline-none ring-1 ring-now"
      />
    </div>
  );
}
