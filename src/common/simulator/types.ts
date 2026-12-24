import { z } from "zod";
import type { ScreenRotation } from "./rotation";

export interface Simulator {
  udid: string;
  name: string;
  /** Such as "iOS 27.2"; simulators of different versions share names. */
  os: string;
  booted: boolean;
  /** Device Hub took the touch input over: the screen shows, but a touch does nothing until it is repaired. */
  touchBlocked: boolean;
}

export const simulatorIdSchema = z.string().regex(/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/);

const ratio = z.number().min(0).max(1);
/** One finger event, placed as a ratio of the screen's width and height. */
export const simulatorTouchSchema = z.object({ type: z.enum(["begin", "move", "end"]), x: ratio, y: ratio });
export type SimulatorTouch = z.infer<typeof simulatorTouchSchema>;

export const SIMULATOR_TOUCH_LIMIT = 200;
export const simulatorTouchesSchema = z.object({ touches: z.array(simulatorTouchSchema).min(1).max(SIMULATOR_TOUCH_LIMIT) });

export type SimulatorsResponse = { ok: true; simulators: Simulator[] } | { ok: false; error: string };
/** The panel in use as it is painted, and how far to turn it for the app to stand upright. */
export interface ScreenShape {
  rotation: ScreenRotation;
  width: number;
  height: number;
  /** Degrees; only a foldable has one. 0 is closed, 180 is flat. */
  hinge?: number;
}

/** The device's body around its screen, as Device Hub draws it, for the panel as it is built. */
export interface SimulatorBezel {
  /** Data URL. */
  image: string;
  /** Data URL of the screen's outline; null when its corners are square. */
  mask: string | null;
  width: number;
  height: number;
  /** Where the screen lies in the body, in the units of its width and height. */
  screen: { x: number; y: number; width: number; height: number };
}

export const simulatorPanelSchema = z.object({ width: z.coerce.number().int().positive(), height: z.coerce.number().int().positive() });

export type SimulatorBezelResponse = { ok: true; bezel: SimulatorBezel | null } | { ok: false; error: string };

export const simulatorFoldSchema = z.object({ degrees: z.number().min(0).max(180) });

export type SimulatorShapeResponse = ({ ok: true } & ScreenShape) | { ok: false; error: string };
export type SimulatorActionResponse = { ok: true } | { ok: false; error: string };
