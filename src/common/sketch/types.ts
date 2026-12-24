import type { z } from "zod";
import type { screenCaptureSchema, screenCommentSchema, screenFrameSchema, sketchColorSchema, sketchItemSchema } from "./schema";

export type SketchColor = z.infer<typeof sketchColorSchema>;
export type SketchItem = z.infer<typeof sketchItemSchema>;
export type SketchKind = SketchItem["kind"];

export interface SketchPoint {
  x: number;
  y: number;
}

export interface SketchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SketchResponse = { ok: true; items: SketchItem[] } | { ok: false; error: string };

export type SketchAgent = Extract<SketchItem, { kind: "agent" }>;
export type SketchArrow = Extract<SketchItem, { kind: "arrow" }>;
export type SketchSecret = Extract<SketchItem, { kind: "secret" }>;
export type SketchSimulator = Extract<SketchItem, { kind: "simulator" }>;
export type ScreenFrame = z.infer<typeof screenFrameSchema>;
export type ScreenComment = z.infer<typeof screenCommentSchema>;
export type ScreenCapture = z.infer<typeof screenCaptureSchema>;
