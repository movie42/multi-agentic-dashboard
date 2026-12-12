import { create } from "zustand";

/** `reading` is one part of '변경 읽기' (a plan item, a feature, a bucket); its path is that part's key. */
export type ExplorerTabKind = "file" | "diff" | "reading";

export interface ExplorerTab {
  /** `<kind>:<path>`, so a file and its diff are two tabs. */
  id: string;
  kind: ExplorerTabKind;
  path: string;
  /** Opened with a single click; the next single click reuses it, as in VS Code. */
  preview: boolean;
  /** The editor holds edits not yet saved. */
  dirty: boolean;
  /** Shown instead of the file name, for a tab that is not a file. */
  title: string | null;
}

interface ExplorerTabsState {
  tabs: ExplorerTab[];
  active: string | null;
  open: (target: { kind: ExplorerTabKind; path: string; title?: string }, options: { preview: boolean }) => void;
  setDirty: (id: string, dirty: boolean) => void;
  activate: (id: string) => void;
  close: (id: string) => void;
  /** A file or folder moved: tabs under it follow. */
  renamed: (from: string, to: string) => void;
  /** A file or folder was deleted: tabs under it close. */
  removed: (target: string) => void;
}

const under = (path: string, target: string) => path === target || path.startsWith(target + "/");

function withoutTab(tabs: ExplorerTab[], active: string | null, id: string): Pick<ExplorerTabsState, "tabs" | "active"> {
  const index = tabs.findIndex((tab) => tab.id === id);
  const rest = tabs.filter((tab) => tab.id !== id);
  if (active !== id) return { tabs: rest, active };
  return { tabs: rest, active: (rest[index] ?? rest[index - 1])?.id ?? null };
}

/** The tabs of one explorer window; each window is its own page, so the store is not shared between worktrees. */
export const useExplorerTabs = create<ExplorerTabsState>()((set) => ({
  tabs: [],
  active: null,
  open: ({ kind, path, title }, { preview }) =>
    set((state) => {
      const id = `${kind}:${path}`;
      const existing = state.tabs.find((tab) => tab.id === id);
      if (existing) {
        const tabs = preview ? state.tabs : state.tabs.map((tab) => (tab.id === id ? { ...tab, preview: false } : tab));
        return { tabs, active: id };
      }
      const tab: ExplorerTab = { id, kind, path, preview, dirty: false, title: title ?? null };
      const previewIndex = preview ? state.tabs.findIndex((other) => other.preview && !other.dirty) : -1;
      if (previewIndex === -1) return { tabs: [...state.tabs, tab], active: id };
      return { tabs: state.tabs.map((other, index) => (index === previewIndex ? tab : other)), active: id };
    }),
  setDirty: (id, dirty) =>
    set((state) => ({ tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, dirty, preview: dirty ? false : tab.preview } : tab)) })),
  activate: (id) => set({ active: id }),
  close: (id) => set((state) => withoutTab(state.tabs, state.active, id)),
  renamed: (from, to) =>
    set((state) => {
      const move = (path: string) => (under(path, from) ? to + path.slice(from.length) : path);
      const tabs = state.tabs.map((tab) => (under(tab.path, from) ? { ...tab, path: move(tab.path), id: `${tab.kind}:${move(tab.path)}` } : tab));
      const activeTab = state.tabs.find((tab) => tab.id === state.active);
      return { tabs, active: activeTab && under(activeTab.path, from) ? `${activeTab.kind}:${move(activeTab.path)}` : state.active };
    }),
  removed: (target) =>
    set((state) =>
      state.tabs.filter((tab) => under(tab.path, target)).reduce((next, tab) => withoutTab(next.tabs, next.active, tab.id), { tabs: state.tabs, active: state.active }),
    ),
}));

/** Renaming would remount these tabs and drop their unsaved edits. */
export function hasDirtyTabUnder(tabs: readonly ExplorerTab[], target: string): boolean {
  return tabs.some((tab) => tab.dirty && under(tab.path, target));
}
