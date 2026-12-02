import { useEffect, useEffectEvent } from "react";

/** Sent by `desktop/main.mjs` on ⌘W; left uncancelled, the window closes. */
export const CLOSE_EVENT = "agent-control:close";

/** Close handlers of what floats over the board, in the order each one opened. */
const layers: (() => void)[] = [];

/** While `open`, ⌘W runs `close` once the layers opened after it are gone. */
export function useCloseLayer(open: boolean, close: () => void): void {
  const onClose = useEffectEvent(close);
  useEffect(() => {
    if (!open) return;
    const layer = () => onClose();
    layers.push(layer);
    return () => {
      const index = layers.indexOf(layer);
      if (index !== -1) layers.splice(index, 1);
    };
  }, [open]);
}

/** Answers ⌘W from the desktop shell: the top layer closes and the window stays. */
export function useCloseShortcut(): void {
  useEffect(() => {
    const onClose = (event: Event) => {
      const top = layers.at(-1);
      if (!top) return;
      event.preventDefault();
      top();
    };
    window.addEventListener(CLOSE_EVENT, onClose);
    return () => window.removeEventListener(CLOSE_EVENT, onClose);
  }, []);
}
