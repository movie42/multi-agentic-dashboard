import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ShellGroup } from "./shellGroups";

interface ShellGroupState {
  groups: ShellGroup[];
  update: (change: (groups: readonly ShellGroup[]) => ShellGroup[]) => void;
}

export const useShellGroupStore = create<ShellGroupState>()(
  persist(
    (set) => ({
      groups: [],
      update: (change) => set((state) => ({ groups: change(state.groups) })),
    }),
    {
      name: "agent-control:shell-groups",
      // `window` is missing on the server and in node tests; zustand then keeps the state in memory only.
      storage: createJSONStorage(() => window.localStorage),
      partialize: (state) => ({ groups: state.groups }),
      skipHydration: true,
    },
  ),
);
