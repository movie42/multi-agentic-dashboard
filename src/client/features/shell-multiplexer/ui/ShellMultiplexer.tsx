"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import {
  launchShell,
  moveFocus,
  resizeSplit,
  RunnerTerminal,
  sessionIdsOf,
  TerminalPanes,
  terminalShortcutOf,
  toggleZoom,
  useRunnerSessions,
  type PaneLayout,
  type SplitDirection,
} from "@/client/entities/runner";
import { CLOSE_EVENT } from "@/client/shared/lib/closeLayers";
import { toastError } from "@/client/shared/model/toastStore";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard } from "@/common/board/types";
import { useShellGroupStore } from "../model/shellGroupStore";
import { addTab, closeIn, groupWith, keepLive, selectTab, splitIn, stepTab, updateTab } from "../model/shellGroups";

interface ShellMultiplexerProps {
  /** The shell the card shows: the lead of its group, or a lone shell. */
  agent: AgentCard;
  onAction: (action: ActionRequest) => Promise<void>;
  onOpenLink: (target: string) => void;
}

interface SplitIconProps {
  direction: SplitDirection;
}

function SplitIcon({ direction }: SplitIconProps) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-4 fill-none stroke-current" strokeWidth={1.6} strokeLinecap="round">
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      <path d={direction === "row" ? "M10 3.5v13" : "M2.5 10h15"} />
    </svg>
  );
}

const TOOL_BUTTON = "flex size-6 items-center justify-center rounded-md text-muted hover:bg-tint hover:text-fg";

function folderName(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

/**
 * A shell card's terminal with Rex-style tabs and Ghostty-style split panes. The keys act only while
 * focus is inside the card: ⌘T new tab, ⌘D / ⌘⇧D split, ⌘W close pane, ⌘⌥ arrows move focus,
 * ⌘⇧Enter zoom, ⌘⇧[ / ⌘⇧] and ⌘1–9 switch tabs.
 */
export function ShellMultiplexer({ agent, onAction, onOpenLink }: ShellMultiplexerProps) {
  const groups = useShellGroupStore((state) => state.groups);
  const update = useShellGroupStore((state) => state.update);
  const connection = useRunnerSessions();
  const sessions = connection.state === "online" ? connection.sessions : null;
  const rootRef = useRef<HTMLDivElement>(null);
  const leadId = agent.terminalHandle ?? agent.id;
  const group = groupWith(groups, leadId);
  const tabs: readonly PaneLayout[] = group?.tabs ?? [{ tree: { kind: "leaf", sessionId: leadId }, focusId: leadId, zoomedId: null }];
  const active = group?.active ?? 0;
  const activeTab = tabs[active] ?? tabs[0];
  const focusId = activeTab?.focusId ?? leadId;

  useEffect(() => {
    void useShellGroupStore.persist.rehydrate();
  }, []);

  // A pane whose shell ended (or that the daemon no longer has) leaves its group, as in Ghostty.
  useEffect(() => {
    if (!sessions) return;
    const live = new Set(sessions.filter((session) => session.status !== "exited").map((session) => session.id));
    useShellGroupStore.getState().update((current) => keepLive(current, live));
  }, [sessions]);

  const cwdOf = (sessionId: string): string => {
    const session = sessions?.find((candidate) => candidate.id === sessionId);
    const here = session?.shell?.cwd;
    const root = agent.worktreePath;
    // A shell outside the worktree would drop off this worktree's board, so it opens at the root instead.
    return here && (here === root || here.startsWith(`${root}/`)) ? here : root;
  };

  const open = (place: (sessionId: string) => void) => {
    const cwd = cwdOf(focusId);
    launchShell(cwd)
      .then((session) => place(session.id))
      .catch((error: unknown) => toastError("runner", error, { cwd }));
  };
  const newTab = () => open((id) => update((current) => addTab(current, leadId, id)));
  const split = (direction: SplitDirection) => open((id) => update((current) => splitIn(current, focusId, id, direction)));
  const changeTab = (change: (tab: PaneLayout) => PaneLayout | null) => update((current) => updateTab(current, focusId, change));
  const newSession = () => void onAction({ type: "launch-agent", worktreePath: agent.worktreePath, prompt: "" });

  const onKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const shortcut = terminalShortcutOf(event.nativeEvent);
    // ⌘W reaches the page as CLOSE_EVENT from the desktop shell.
    if (!shortcut || shortcut.type === "close") return;
    event.preventDefault();
    event.stopPropagation();
    if (shortcut.type === "new-tab") newTab();
    else if (shortcut.type === "split") split(shortcut.direction);
    else if (shortcut.type === "focus") changeTab((tab) => moveFocus(tab, shortcut.side));
    else if (shortcut.type === "zoom") changeTab(toggleZoom);
    else if (shortcut.type === "step-tab") update((current) => stepTab(current, leadId, shortcut.delta));
    else update((current) => selectTab(current, leadId, shortcut.index));
  };

  // ⌘W closes the focused pane of a group; a lone shell keeps the board's own ⌘W.
  const onClose = useEffectEvent((event: Event) => {
    if (!group || !rootRef.current?.contains(document.activeElement)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    update((current) => closeIn(current, focusId));
    void onAction({ type: "close-terminal", terminalHandle: focusId });
  });
  useEffect(() => {
    const close = (event: Event) => onClose(event);
    window.addEventListener(CLOSE_EVENT, close, { capture: true });
    return () => window.removeEventListener(CLOSE_EVENT, close, { capture: true });
  }, []);

  return (
    <div ref={rootRef} onKeyDownCapture={onKey} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 pb-1">
        <ul role="tablist" aria-label="터미널 탭" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {tabs.map((tab, index) => (
            <li key={sessionIdsOf(tab.tree)[0]} role="presentation">
              <button
                type="button"
                role="tab"
                aria-selected={index === active}
                onClick={() => update((current) => selectTab(current, leadId, index))}
                className={`max-w-40 truncate rounded-md px-2 py-0.5 font-mono text-[12px] ${
                  index === active ? "bg-tint font-semibold text-fg" : "text-muted hover:bg-tint/60 hover:text-fg"
                }`}
              >
                {folderName(cwdOf(tab.focusId))}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" aria-label="새 탭" title="새 탭 (⌘T)" onClick={newTab} className={TOOL_BUTTON}>
          {ACTION_ICONS.terminal}
        </button>
        <button type="button" aria-label="새 세션" title="새 세션" onClick={newSession} className={TOOL_BUTTON}>
          {ACTION_ICONS.session}
        </button>
        <button type="button" aria-label="좌우로 나누기" title="좌우로 나누기 (⌘D)" onClick={() => split("row")} className={TOOL_BUTTON}>
          <SplitIcon direction="row" />
        </button>
        <button type="button" aria-label="위아래로 나누기" title="위아래로 나누기 (⌘⇧D)" onClick={() => split("column")} className={TOOL_BUTTON}>
          <SplitIcon direction="column" />
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        {tabs.map((tab, index) => (
          <div key={sessionIdsOf(tab.tree)[0]} className={`absolute inset-0 ${index === active ? "" : "hidden"}`}>
            <TerminalPanes
              layout={tab}
              onFocus={(sessionId) => update((current) => updateTab(current, sessionId, (layout) => ({ ...layout, focusId: sessionId })))}
              onResize={(path, ratio) => update((current) => updateTab(current, tab.focusId, (layout) => resizeSplit(layout, path, ratio)))}
              renderPane={(sessionId) => (
                <RunnerTerminal sessionId={sessionId} cwd={agent.worktreePath} onOpenLink={onOpenLink} focused={index === active && tab.focusId === sessionId} />
              )}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
