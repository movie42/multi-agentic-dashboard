import { useEffect } from "react";
import { create } from "zustand";
import { useDocViewerStore } from "@/client/features/view-doc";
import { useCloseLayer } from "@/client/shared/lib/closeLayers";

/** Whether 시아's chat panel is open; the canvas shows it as its fixed first tab, other screens as a panel of their own. */
const useSiaPanel = create<{ open: boolean }>(() => ({ open: false }));

export function useSiaPanelOpen(): boolean {
  return useSiaPanel((state) => state.open);
}

export function openSiaPanel(): void {
  useSiaPanel.setState({ open: true });
}

export function closeSiaPanel(): void {
  useSiaPanel.setState({ open: false });
}

export function toggleSiaPanel(): void {
  useSiaPanel.setState((state) => ({ open: !state.open }));
}

/** ⌘J opens and closes the panel; while her full screen shows, the panel stays shut. */
export function useSiaPanelShortcut(fullScreen: () => boolean): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey || event.code !== "KeyJ") return;
      event.preventDefault();
      if (fullScreen()) return;
      toggleSiaPanel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
}

/**
 * ⌘W closes the panel while it shows. Her full screen keeps it shut, and on the canvas her tab
 * sits behind any document brought in front of it.
 */
export function useSiaPanelCloseLayer({ onCanvas, fullScreen }: { onCanvas: boolean; fullScreen: boolean }): void {
  const open = useSiaPanelOpen();
  const docInFront = useDocViewerStore((state) => state.tabs.some((tab) => tab.target === state.active));
  useCloseLayer(open && !fullScreen && !(onCanvas && docInFront), closeSiaPanel);
}
