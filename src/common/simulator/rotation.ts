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
