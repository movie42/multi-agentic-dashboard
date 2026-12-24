import type { ScreenRotation } from "@/common/simulator/rotation";
import type { FoldingBody } from "@/common/simulator/types";

interface Point {
  x: number;
  y: number;
}

/** A panel that lies flat, as built in and then turned around its middle. Lengths are in shares of the picture's width or height. */
interface FlatScreen {
  middle: Point;
  width: number;
  height: number;
  angle: number;
}

export interface DevicePose {
  panel: string;
  /** Degrees clockwise, counted on past a full turn so that a turn takes the short way. */
  angle: number;
  /** The panel was swapped by a fold: the device did not turn, though its new panel is built in another way round. */
  jump: boolean;
}

export function nextPose(pose: DevicePose | null, { width, height, rotation }: { width: number; height: number; rotation: ScreenRotation }): DevicePose {
  const panel = `${width}x${height}`;
  if (!pose || pose.panel !== panel) return { panel, angle: rotation, jump: true };
  const way = (((rotation - pose.angle) % 360) + 540) % 360 - 180;
  return { panel, angle: pose.angle + way, jump: false };
}

/** The body's picture is this much wider than high. */
export const BODY_ASPECT = 10 / 9;

interface Leaf {
  corners: Point[];
  /** In shares of the panel. */
  part: { x: number; y: number; width: number; height: number };
}

const leavesOf = (pieces: FoldingBody["pieces"]): Leaf[] =>
  pieces.map((piece) => {
    const [x = 0, y = 0, width = 0, height = 0] = piece[4] ?? [];
    return { corners: piece.slice(0, 4).map(([left = 0, top = 0]) => ({ x: left, y: top })), part: { x, y, width, height } };
  });

const CORNER: Point = { x: 0, y: 0 };

/** The place on a leaf, in shares of it, that perspective shows at this point; outside 0 to 1 when the point is beside it. */
function placeOnLeaf([a = CORNER, b = CORNER, c = CORNER, d = CORNER]: Point[], at: Point): Point {
  // The projective map of the unit square onto the four corners, solved backwards.
  const bend = { x: a.x - b.x + c.x - d.x, y: a.y - b.y + c.y - d.y };
  const right = { x: b.x - c.x, y: b.y - c.y };
  const low = { x: d.x - c.x, y: d.y - c.y };
  const area = right.x * low.y - low.x * right.y;
  const g = (bend.x * low.y - low.x * bend.y) / area;
  const h = (right.x * bend.y - bend.x * right.y) / area;
  const across = { x: b.x - a.x + g * (b.x - at.x), y: b.y - a.y + g * (b.y - at.y) };
  const down = { x: d.x - a.x + h * (d.x - at.x), y: d.y - a.y + h * (d.y - at.y) };
  const from = { x: at.x - a.x, y: at.y - a.y };
  const whole = across.x * down.y - down.x * across.y;
  return { x: (from.x * down.y - down.x * from.y) / whole, y: (across.x * from.y - from.x * across.y) / whole };
}

const within = (share: number) => Math.min(1, Math.max(0, share));

/** The place on the panel, in shares of its size, under a point of the body's picture; the nearest edge for one beside it. */
export function panelPlace(pieces: FoldingBody["pieces"], at: Point): Point {
  const [nearest] = leavesOf(pieces)
    .map(({ corners, part }) => {
      const place = placeOnLeaf(corners, at);
      const kept = { x: within(place.x), y: within(place.y) };
      return { beside: Math.hypot(place.x - kept.x, place.y - kept.y), x: part.x + kept.x * part.width, y: part.y + kept.y * part.height };
    })
    .toSorted((one, other) => one.beside - other.beside);
  return { x: within(nearest?.x ?? 0), y: within(nearest?.y ?? 0) };
}

/** Where the panel lies on the body's picture while it is flat; null when it is not all there. */
export function flatScreen(pieces: FoldingBody["pieces"]): FlatScreen | null {
  const leaves = leavesOf(pieces);
  const first = leaves.find(({ part }) => part.x === 0 && part.y === 0);
  const last = leaves.find(({ part }) => part.x === 0 && part.y + part.height > 0.999);
  const [topLeft, topRight] = first?.corners ?? [];
  const bottomLeft = last?.corners[3];
  if (!topLeft || !topRight || !bottomLeft) return null;
  const way = (to: Point) => ({ x: (to.x - topLeft.x) * BODY_ASPECT, y: to.y - topLeft.y });
  const top = way(topRight);
  const side = way(bottomLeft);
  return {
    middle: { x: (topRight.x + bottomLeft.x) / 2, y: (topRight.y + bottomLeft.y) / 2 },
    width: Math.hypot(top.x, top.y) / BODY_ASPECT,
    height: Math.hypot(side.x, side.y),
    angle: (Math.atan2(top.y, top.x) * 180) / Math.PI,
  };
}
