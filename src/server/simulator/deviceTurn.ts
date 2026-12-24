import type { ScreenRotation } from "@/common/simulator/rotation";
import { isInnerPanel } from "@/common/simulator/panels";

interface Reported {
  width: number;
  height: number;
  /** Which way the app inside stands; asked for once a second, so it is late after a turn and wrong right after a fold. */
  orientation?: string | null;
}

/** A quarter clockwise at a time. */
export const ORIENTATIONS = ["portrait", "landscape_left", "portrait_upside_down", "landscape_right"];
/** The inner panel is built in lying on its side. */
const INNER_QUARTERS = 1;
/** By then the reported orientation has caught up with a turn or a fold. */
const SETTLED_MS = 4000;

const ROTATIONS: readonly ScreenRotation[] = [0, 90, 180, 270];

/** Which way a foldable is held. The simulator does not tell, so it is kept from the turns made here and from what settled apps report. */
export function createDeviceTurn() {
  const state: { quarters: number | null; known: boolean; panel: string; reported: string | null; changedAt: number } = { quarters: null, known: false, panel: "", reported: null, changedAt: 0 };

  return {
    /** How far to turn the picture for the device to stand as it is held. */
    rotation(reported: Reported, now: number): ScreenRotation {
      const inner = isInnerPanel(reported) ? INNER_QUARTERS : 0;
      const panel = `${reported.width}x${reported.height}`;
      if (state.panel !== panel) {
        state.panel = panel;
        state.changedAt = now;
      }
      // Apps on the cover stand still, and right after a fold it still reports for the inner panel.
      if (!inner) return ROTATIONS[state.quarters ?? 0] ?? 0;
      const orientation = reported.orientation ?? null;
      const settled = now - state.changedAt >= SETTLED_MS;
      if (state.quarters === null || !state.known || (settled && orientation !== state.reported)) {
        const quarters = ORIENTATIONS.indexOf(orientation ?? "");
        state.quarters = quarters < 0 ? 0 : (quarters - inner + 4) % 4;
      }
      state.known ||= settled;
      state.reported = orientation;
      return ROTATIONS[(state.quarters + inner) % 4] ?? 0;
    },
    /** The way it is held; null until that is sure. */
    held(): string | null {
      return state.known && state.quarters !== null ? (ORIENTATIONS[state.quarters] ?? null) : null;
    },
    /** Turns it a quarter clockwise and names the way it is held then. */
    next(now: number): string {
      state.quarters = ((state.quarters ?? 0) + 1) % 4;
      state.changedAt = now;
      state.known = true;
      return ORIENTATIONS[state.quarters] ?? "portrait";
    },
  };
}
