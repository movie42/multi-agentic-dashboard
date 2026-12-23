import { z } from "zod";
import type { ScreenRotation } from "./rotation";

export interface Simulator {
  udid: string;
  name: string;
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
export type SimulatorRotationResponse = { ok: true; rotation: ScreenRotation } | { ok: false; error: string };
export type SimulatorActionResponse = { ok: true } | { ok: false; error: string };
