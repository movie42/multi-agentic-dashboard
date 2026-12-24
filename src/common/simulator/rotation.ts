/** Degrees clockwise. */
export type ScreenRotation = 0 | 90 | 180 | 270;

/** How far to turn a simulator's picture for the app to stand upright: it arrives as the panel is built, however the device is held. */
export function rotationOf({ width, height, orientation }: { width: number; height: number; orientation?: string | null }): ScreenRotation {
  if (orientation === "portrait_upside_down") return 180;
  if (width > height) return 0;
  if (orientation === "landscape_left") return 90;
  return orientation === "landscape_right" ? 270 : 0;
}

/** The place on the picture as it arrives, in shares of its size, under a point on the turned picture. */
export function rawPoint(rotation: ScreenRotation, { x, y }: { x: number; y: number }): { x: number; y: number } {
  if (rotation === 90) return { x: y, y: 1 - x };
  if (rotation === 180) return { x: 1 - x, y: 1 - y };
  return rotation === 270 ? { x: 1 - y, y: x } : { x, y };
}

/** The other way: the point on the turned picture over a place on the picture as it arrives. */
export function turnedPoint(rotation: ScreenRotation, { x, y }: { x: number; y: number }): { x: number; y: number } {
  if (rotation === 90) return { x: 1 - y, y: x };
  if (rotation === 180) return { x: 1 - x, y: 1 - y };
  return rotation === 270 ? { x: y, y: 1 - x } : { x, y };
}

/** How far down the screen the home bar's reach begins. */
const HOME_REACH = 0.93;
/** The panel's sides as the simulator numbers them, by what lies at the bottom of the turned screen. */
const BOTTOM_EDGE: Record<ScreenRotation, number> = { 0: 3, 90: 4, 180: 2, 270: 1 };

/** The panel's side a drag that starts at this height came in over; only the bottom one, where a swipe goes home. */
export const homeEdge = (rotation: ScreenRotation, y: number): number | undefined => (y >= HOME_REACH ? BOTTOM_EDGE[rotation] : undefined);

/** A way across the turned screen as a way across the picture as it arrives. */
export function rawDelta(rotation: ScreenRotation, { dx, dy }: { dx: number; dy: number }): { dx: number; dy: number } {
  if (rotation === 90) return { dx: dy, dy: -dx };
  if (rotation === 180) return { dx: -dx, dy: -dy };
  return rotation === 270 ? { dx: -dy, dy: dx } : { dx, dy };
}
