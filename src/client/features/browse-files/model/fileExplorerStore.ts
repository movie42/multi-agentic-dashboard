import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface FileExplorerState {
  /** Expanded folders per worktree, as absolute paths. */
  expanded: Record<string, string[]>;
  toggleDir: (root: string, dir: string) => void;
  setExpanded: (root: string, dir: string, open: boolean) => void;
  /** Expands every folder between the root and `file`. */
  reveal: (root: string, file: string) => void;
  collapseAll: (root: string) => void;
}

function ancestorsOf(file: string, root: string): string[] {
  if (!file.startsWith(root + "/")) return [];
  const parts = file.slice(root.length + 1).split("/").slice(0, -1);
  return parts.map((_, index) => `${root}/${parts.slice(0, index + 1).join("/")}`);
}

export const useFileExplorerStore = create<FileExplorerState>()(
  persist(
    (set) => ({
      expanded: {},
      toggleDir: (root, dir) =>
        set((state) => {
          const current = state.expanded[root] ?? [];
          const next = current.includes(dir) ? current.filter((item) => item !== dir) : [...current, dir];
          return { expanded: { ...state.expanded, [root]: next } };
        }),
      setExpanded: (root, dir, open) =>
        set((state) => {
          const current = state.expanded[root] ?? [];
          if (current.includes(dir) === open) return {};
          const next = open ? [...current, dir] : current.filter((item) => item !== dir);
          return { expanded: { ...state.expanded, [root]: next } };
        }),
      reveal: (root, file) =>
        set((state) => {
          const current = state.expanded[root] ?? [];
          const missing = ancestorsOf(file, root).filter((dir) => !current.includes(dir));
          if (missing.length === 0) return {};
          return { expanded: { ...state.expanded, [root]: [...current, ...missing] } };
        }),
      collapseAll: (root) => set((state) => ({ expanded: { ...state.expanded, [root]: [] } })),
    }),
    {
      name: "agent-control:file-explorer",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ expanded: state.expanded }),
      skipHydration: true,
    },
  ),
);
