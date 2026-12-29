import { z } from "zod";
import { MAX_SESSION_INPUT } from "@/common/actions/limits";
import { AGENT_EFFORTS, AGENT_MODELS, AGENT_SHAPES } from "@/common/roles/roles";
import { deviceIdSchema } from "@/common/simulator/types";

export const SKETCH_TEXT_LIMIT = 5000;
export const SKETCH_ITEM_LIMIT = 2000;
export const SKETCH_POINT_LIMIT = 4000;
export const SKETCH_LABEL_LIMIT = 200;
export const SKETCH_SECRET_LIMIT = 50;
export const SKETCH_COMMENT_LIMIT = 200;
export const SKETCH_CAPTURE_LIMIT = 100;

/** An environment variable name; a `KEY=value` line is not a key. */
export const secretKeySchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).max(128);

export const SKETCH_COLORS = ["ink", "yellow", "orange", "red", "green", "teal", "blue", "violet", "gray"] as const;
export const sketchColorSchema = z.enum(SKETCH_COLORS);

const finite = z.number().finite();
/** The frame or section the item sits in (a section holding frames: the first of them), and where its corner was when the item was put there. */
const parent = z.object({ id: z.string().min(1), x: finite, y: finite }).optional();
const box = { id: z.string().min(1), x: finite, y: finite, w: finite.positive(), h: finite.positive(), color: sketchColorSchema, parent };

const ratio = z.number().min(0).max(1);
/** A screen frozen to comment on: a kept picture and its size in pixels. */
export const screenFrameSchema = z.object({ path: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive() });
/** A comment on a frozen screen; its place is a share of the screen's size, and `w` and `h` are 0 for a point. */
export const screenCommentSchema = z.object({
  id: z.string().min(1),
  frame: screenFrameSchema,
  x: ratio,
  y: ratio,
  w: ratio,
  h: ratio,
  text: z.string().min(1).max(SKETCH_TEXT_LIMIT),
  sent: z.boolean(),
});

/** A screenshot or a recording of a simulator, kept as a file. */
export const screenCaptureSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["image", "video"]),
  path: z.string().min(1),
  at: z.number().int().nonnegative(),
  /** A recording's length. */
  seconds: z.number().nonnegative().optional(),
  sent: z.boolean(),
  /** The device's agent took it, not a person. */
  byAgent: z.boolean().optional(),
});

export const sketchItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("note"),
    ...box,
    text: z.string().max(SKETCH_TEXT_LIMIT),
    /** When a canvas agent last wrote its answer here; a save from a board older than that keeps the answer. */
    answeredAt: z.number().int().nonnegative().optional(),
  }),
  z.object({ kind: z.literal("text"), ...box, text: z.string().max(SKETCH_TEXT_LIMIT) }),
  z.object({ kind: z.literal("rect"), ...box, text: z.string().max(SKETCH_TEXT_LIMIT).optional() }),
  z.object({ kind: z.literal("ellipse"), ...box, text: z.string().max(SKETCH_TEXT_LIMIT).optional() }),
  z.object({
    kind: z.literal("arrow"),
    id: z.string().min(1),
    x1: finite,
    y1: finite,
    x2: finite,
    y2: finite,
    color: sketchColorSchema,
    parent,
    /** The item or session each end is attached to; an attached end follows it. */
    from: z.string().min(1).optional(),
    to: z.string().min(1).optional(),
    /** The branch name a judge agent picks this line by. */
    label: z.string().max(SKETCH_LABEL_LIMIT).optional(),
    /** The work a simulator's line handed to its session. */
    prompt: z.string().max(MAX_SESSION_INPUT).optional(),
  }),
  /** Key names only: the values live in the macOS keychain. */
  z.object({ kind: z.literal("secret"), ...box, keys: z.array(secretKeySchema).max(SKETCH_SECRET_LIMIT) }),
  z.object({
    kind: z.literal("section"),
    ...box,
    title: z.string().max(SKETCH_LABEL_LIMIT),
    /** The worktree and project frames it holds whole, decided when it was put down; it is drawn and moved with them. */
    holds: z.array(z.string().min(1)).max(SKETCH_ITEM_LIMIT).optional(),
  }),
  z.object({
    kind: z.literal("agent"),
    ...box,
    shape: z.enum(AGENT_SHAPES),
    /** null: the shape's role. */
    role: z.string().min(1).nullable(),
    persona: z.string().max(SKETCH_TEXT_LIMIT).nullable(),
    prompt: z.string().max(SKETCH_TEXT_LIMIT),
    /** null: 자동, the role's default. */
    model: z.enum(AGENT_MODELS).nullable(),
    effort: z.enum(AGENT_EFFORTS).nullable(),
    /** The runner session once started. */
    sessionId: z.string().min(1).nullable(),
    /** The folder it works in, taken from the frame it was put in. */
    cwd: z.string().min(1).nullable().optional(),
  }),
  z.object({
    kind: z.literal("simulator"),
    ...box,
    /** The simulator shown; null until a person picks one. The name still reads when that simulator is off. */
    device: z.object({ udid: deviceIdSchema, name: z.string().max(SKETCH_LABEL_LIMIT) }).nullable(),
    /** The frozen screen shown to comment on; the live screen shows without one. */
    frame: screenFrameSchema.optional(),
    comments: z.array(screenCommentSchema).max(SKETCH_COMMENT_LIMIT).optional(),
    captures: z.array(screenCaptureSchema).max(SKETCH_CAPTURE_LIMIT).optional(),
    /** A session put it here: the box it goes beside, until a canvas that knows where that box is gives it a spot. */
    beside: z.string().min(1).optional(),
  }),
  z.object({ kind: z.literal("pen"), id: z.string().min(1), points: z.array(z.tuple([finite, finite])).min(1).max(SKETCH_POINT_LIMIT), color: sketchColorSchema, parent }),
]);

export const sketchItemsSchema = z.array(sketchItemSchema).max(SKETCH_ITEM_LIMIT);

export const sketchPutSchema = z.object({ key: z.string().min(1), items: sketchItemsSchema });
