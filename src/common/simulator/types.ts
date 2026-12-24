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
export const simulatorTouchSchema = z.object({
  type: z.enum(["begin", "move", "end"]),
  x: ratio,
  y: ratio,
  /** The side of the panel the drag came in over: 1 left, 2 top, 3 bottom, 4 right. iOS takes such a drag as its own, like the swipe home. */
  edge: z.number().int().min(1).max(4).optional(),
});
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
  /** Since when it records, in milliseconds; unset while it does not. */
  recordingSince?: number;
}

/** A key by its name in the simulator, or a button of the body by its HID codes. */
export const simulatorPressSchema = z.union([z.object({ key: z.enum(["home", "app_switcher"]) }), z.object({ page: z.number().int().positive(), usage: z.number().int().positive() })]);
export type SimulatorPress = z.infer<typeof simulatorPressSchema>;

/** How far the wheel went, in shares of the panel, and over which point. */
export const simulatorScrollSchema = z.object({ x: ratio, y: ratio, dx: z.number().finite(), dy: z.number().finite() });
export type SimulatorScroll = z.infer<typeof simulatorScrollSchema>;

export interface SimulatorRecording {
  path: string;
  seconds: number;
}
export type SimulatorRecordingResponse = ({ ok: true } & SimulatorRecording) | { ok: false; error: string };

export const recordingScenesSchema = z.object({ path: z.string().min(1), seconds: z.number().nonnegative() });
export type RecordingScenesResponse = { ok: true; scenes: { path: string; at: number }[] } | { ok: false; error: string };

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
  /** The body's buttons a person can press, placed like the screen. */
  buttons: { name: string; page: number; usage: number; x: number; y: number; width: number; height: number }[];
}

export const simulatorPanelSchema = z.object({ width: z.coerce.number().int().positive(), height: z.coerce.number().int().positive() });

export type SimulatorBezelResponse = { ok: true; bezel: SimulatorBezel | null } | { ok: false; error: string };

export const simulatorFoldSchema = z.object({ degrees: z.number().min(0).max(180) });

export type SimulatorShapeResponse = ({ ok: true } & ScreenShape) | { ok: false; error: string };
export type SimulatorActionResponse = { ok: true } | { ok: false; error: string };
