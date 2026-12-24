import { COVER_PANEL, INNER_PANEL, isInnerPanel } from "@/common/simulator/panels";

interface Panel {
  width: number;
  height: number;
}

/** iOS swaps panels somewhere in between, depending on the way the hinge goes. */
const COVER_BELOW = 25;
const INNER_ABOVE = 120;
/** How long the hinge stands still before the swap must be over. */
const STILL_MS = 600;

/**
 * serve-sim learns from the simulator's log which panel is lit and misses it on a busy Mac; it then goes on showing the
 * dark one. Gives the panel to show instead, null while the shown one is right or it is too early to tell.
 */
export function createPanelWatch() {
  const state: { hinge: number | undefined; since: number } = { hinge: undefined, since: 0 };
  return ({ width, height, hinge }: Panel & { hinge?: number }, now: number): Panel | null => {
    if (hinge !== state.hinge) {
      state.hinge = hinge;
      state.since = now;
    }
    if (hinge === undefined || now - state.since < STILL_MS) return null;
    const inner = isInnerPanel({ width, height });
    if (hinge > INNER_ABOVE && !inner) return INNER_PANEL;
    return hinge < COVER_BELOW && inner ? COVER_PANEL : null;
  };
}
