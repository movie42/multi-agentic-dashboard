import { closePane, keepSessions, newLayout, sessionIdsOf, splitFocused, type PaneLayout, type SplitDirection } from "@/client/entities/runner";

/**
 * A shell terminal that holds tabs and split panes, as Rex and Ghostty do. Each tab is a pane layout
 * of shell session ids. The group's lead (the first pane of its first tab) is the one shell the
 * canvas and the session tabs show; every other member stays inside the lead's card.
 */
export interface ShellGroup {
  tabs: PaneLayout[];
  active: number;
}

export function leadOf(group: ShellGroup): string | null {
  const first = group.tabs[0];
  return first ? (sessionIdsOf(first.tree)[0] ?? null) : null;
}

function membersOf(group: ShellGroup): string[] {
  return group.tabs.flatMap((tab) => sessionIdsOf(tab.tree));
}

export function groupWith(groups: readonly ShellGroup[], sessionId: string): ShellGroup | null {
  return groups.find((group) => membersOf(group).includes(sessionId)) ?? null;
}

/** One shell in one pane is no group any more; it goes back to being a plain shell. */
function tidy(groups: readonly ShellGroup[]): ShellGroup[] {
  return groups.filter((group) => group.tabs.length > 1 || group.tabs.some((tab) => tab.tree.kind === "split"));
}

function settle(group: ShellGroup, tabs: PaneLayout[]): ShellGroup | null {
  if (tabs.length === 0) return null;
  return { tabs, active: Math.min(group.active, tabs.length - 1) };
}

/** Change the group that holds `sessionId`, or a fresh group of that one shell when none does. */
function updateGroup(groups: readonly ShellGroup[], sessionId: string, change: (group: ShellGroup) => ShellGroup | null): ShellGroup[] {
  const target = groupWith(groups, sessionId);
  if (!target) return tidy([...groups, ...[change({ tabs: [newLayout(sessionId)], active: 0 })].flatMap((group) => (group ? [group] : []))]);
  return tidy(groups.flatMap((group) => (group === target ? (change(group) ?? []) : [group])));
}

function tabIndexOf(group: ShellGroup, sessionId: string): number {
  return group.tabs.findIndex((tab) => sessionIdsOf(tab.tree).includes(sessionId));
}

export function addTab(groups: readonly ShellGroup[], sessionId: string, newId: string): ShellGroup[] {
  return updateGroup(groups, sessionId, (group) => ({ tabs: [...group.tabs, newLayout(newId)], active: group.tabs.length }));
}

export function splitIn(groups: readonly ShellGroup[], sessionId: string, newId: string, direction: SplitDirection): ShellGroup[] {
  return updateTab(groups, sessionId, (tab) => splitFocused(tab, newId, direction));
}

/** Change the tab that holds `sessionId`; a tab the change empties closes. */
export function updateTab(groups: readonly ShellGroup[], sessionId: string, change: (tab: PaneLayout) => PaneLayout | null): ShellGroup[] {
  return updateGroup(groups, sessionId, (group) => {
    const index = tabIndexOf(group, sessionId);
    const tabs = group.tabs.flatMap((tab, at) => (at === index ? (change(tab) ?? []) : [tab]));
    return settle({ ...group, active: tabs.length < group.tabs.length && group.active > index ? group.active - 1 : group.active }, tabs);
  });
}

export function closeIn(groups: readonly ShellGroup[], sessionId: string): ShellGroup[] {
  return updateTab(groups, sessionId, (tab) => closePane(tab, sessionId));
}

export function selectTab(groups: readonly ShellGroup[], sessionId: string, index: number): ShellGroup[] {
  return updateGroup(groups, sessionId, (group) => (index >= 0 && index < group.tabs.length ? { ...group, active: index } : group));
}

export function stepTab(groups: readonly ShellGroup[], sessionId: string, delta: number): ShellGroup[] {
  return updateGroup(groups, sessionId, (group) => ({ ...group, active: (group.active + delta + group.tabs.length) % group.tabs.length }));
}

export function keepLive(groups: readonly ShellGroup[], live: ReadonlySet<string>): ShellGroup[] {
  return tidy(
    groups.flatMap((group) => {
      const tabs = group.tabs.flatMap((tab) => keepSessions(tab, live) ?? []);
      return settle(group, tabs) ?? [];
    }),
  );
}

export function hiddenIdsOf(groups: readonly ShellGroup[]): ReadonlySet<string> {
  return new Set(groups.flatMap((group) => membersOf(group).slice(1)));
}
