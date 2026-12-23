/** Exposed by `desktop/preload.cjs`; absent when the board runs in a plain browser. */
interface DesktopBridge {
  notify(payload: { id: string; title: string; body: string }): void;
  onOpenAgent(callback: (agentId: string) => void): () => void;
  /** Paints a simulator's own surface into every `canvas[data-simulator]` of that id. Absent in an app built before it. */
  simulatorScreen?: {
    watch(udid: string, size: { width: number; height: number }): void;
    unwatch(udid: string): void;
  };
}

declare global {
  interface Window {
    agentControl?: DesktopBridge;
  }
}

export function desktopBridge(): DesktopBridge | null {
  return typeof window === "undefined" ? null : (window.agentControl ?? null);
}
