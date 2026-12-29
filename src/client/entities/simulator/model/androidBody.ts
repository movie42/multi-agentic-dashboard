import type { ScreenRotation } from "@/common/simulator/rotation";
import type { PanelSize, ScreenShape } from "@/common/simulator/types";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One flat part of the body, or the cover panel: where its screen lies in it, and which part of the picture it shows. All in shares. */
export interface Face {
  /** Its place on the open body; the cover's is the one it takes once closed. */
  box: Box;
  screen: Box;
  picture: Box;
}

export interface AndroidBody {
  /** Of the whole open body. */
  aspect: number;
  still: Face;
  /** The half that moves, as CSS transforms: about `origin`, by `turn`; `back` puts the cover panel on its back, and `shift` keeps the whole in the middle. */
  fold: { flap: Face; cover: Face; origin: string; turn: string; back: string; shift: string } | null;
  /** By the middle of each, on the body's edge; `upright` when it runs up and down. */
  buttons: { name: string; page: number; usage: number; x: number; y: number; upright: boolean }[];
}

/** As long as the server moves the hinge. */
export const FOLD_MS = 700;
/** The rim around the screen, in shares of a part's shortest side. */
const RIM = 0.049;
const COVER_RIM = 0.6;
const WHOLE: Box = { x: 0, y: 0, width: 1, height: 1 };

/** How far down the right side each one is, with its HID codes. */
const BUTTONS = [
  { name: "Volume Up", page: 12, usage: 233, along: 0.2 },
  { name: "Volume Down", page: 12, usage: 234, along: 0.28 },
  { name: "Sleep/Wake", page: 12, usage: 48, along: 0.39 },
];

/** Where the device's own left side is, and how its left half closes from there. */
const LEFT_SIDE = {
  0: { half: { x: 0, y: 0 }, axis: "Y", way: 1, origin: "100% 50%" },
  90: { half: { x: 0, y: 0.5 }, axis: "X", way: 1, origin: "50% 0%" },
  180: { half: { x: 0.5, y: 0 }, axis: "Y", way: -1, origin: "0% 50%" },
  270: { half: { x: 0, y: 0 }, axis: "X", way: -1, origin: "50% 100%" },
} as const;

const area = ({ width, height }: PanelSize) => width * height;
const sideways = (turned: ScreenRotation) => turned === 90 || turned === 270;
const turnedSize = ({ width, height }: PanelSize, turned: ScreenRotation): PanelSize => (sideways(turned) ? { width: height, height: width } : { width, height });

/** A point of the upright device, both in shares, after it turned counterclockwise. */
function turnedPlace({ x, y }: { x: number; y: number }, turned: ScreenRotation): { x: number; y: number } {
  if (turned === 90) return { x: y, y: 1 - x };
  if (turned === 180) return { x: 1 - x, y: 1 - y };
  return turned === 270 ? { x: 1 - y, y: x } : { x, y };
}

/** Whether a picture is of the outer panel. */
export const isCover = (picture: PanelSize, { panels }: ScreenShape): boolean =>
  panels !== undefined && Math.abs(area(picture) - area(panels.cover)) < Math.abs(area(picture) - area(panels.inner));

/** The largest place for the cover panel on the back of a half. */
function coverScreen(half: PanelSize, cover: PanelSize, rim: number): Box {
  const scale = Math.min((half.width - 2 * rim) / cover.width, (half.height - 2 * rim) / cover.height);
  const width = (cover.width * scale) / half.width;
  const height = (cover.height * scale) / half.height;
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/** One half of the open body; its screen reaches the hinge. */
function halfFace(at: { x: number; y: number }, half: PanelSize, rim: number, split: "X" | "Y"): Face {
  const [across, down] = [rim / half.width, rim / half.height];
  if (split === "Y")
    return {
      box: { ...at, width: 0.5, height: 1 },
      screen: { x: at.x === 0 ? across : 0, y: down, width: 1 - across, height: 1 - 2 * down },
      picture: { ...at, width: 0.5, height: 1 },
    };
  return {
    box: { ...at, width: 1, height: 0.5 },
    screen: { x: across, y: at.y === 0 ? down : 0, width: 1 - 2 * across, height: 1 - down },
    picture: { ...at, width: 1, height: 0.5 },
  };
}

/** The body an Android device is drawn with, the way it is turned and folded now. */
export function androidBody(shape: ScreenShape): AndroidBody {
  const turned = shape.turned ?? 0;
  const { panels } = shape;
  const buttons = BUTTONS.map(({ along, ...button }) => ({ ...button, ...turnedPlace({ x: 1, y: along }, turned), upright: !sideways(turned) }));
  if (!panels) {
    const rim = RIM * Math.min(shape.width, shape.height);
    const [width, height] = [shape.width + 2 * rim, shape.height + 2 * rim];
    const screen = { x: rim / width, y: rim / height, width: shape.width / width, height: shape.height / height };
    return { aspect: width / height, still: { box: WHOLE, screen, picture: WHOLE }, fold: null, buttons };
  }

  const inner = turnedSize(panels.inner, turned);
  const { half, axis, way, origin } = LEFT_SIDE[turned];
  const rim = RIM * Math.min(panels.inner.width / 2, panels.inner.height);
  const [width, height] = [inner.width + 2 * rim, inner.height + 2 * rim];
  const part = axis === "Y" ? { width: width / 2, height } : { width, height: height / 2 };
  const other = axis === "Y" ? { x: 0.5 - half.x, y: 0 } : { x: 0, y: 0.5 - half.y };
  const still = halfFace(other, part, rim, axis);
  const closed = 180 - (shape.hinge ?? 180);
  // The closed device is only the still half, which stands off the middle by a quarter of the body.
  const shift = (away: number) => (away === 0 || closed === 0 ? 0 : Math.sign(away) * 25 * (closed / 180));
  return {
    aspect: width / height,
    still,
    fold: {
      flap: halfFace(half, part, rim, axis),
      cover: { box: still.box, screen: coverScreen(part, turnedSize(panels.cover, turned), rim * COVER_RIM), picture: WHOLE },
      origin,
      turn: `rotate${axis}(${closed === 0 ? 0 : way * closed}deg)`,
      back: `rotate${axis}(180deg)`,
      shift: `translate(${shift(half.x - other.x)}%, ${shift(half.y - other.y)}%)`,
    },
    buttons,
  };
}
