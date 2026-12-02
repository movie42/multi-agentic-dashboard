export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

const CORNERS: readonly Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

export const DEFAULT_CORNER: Corner = "bottom-right";

/** The button stays only in a corner: wherever it is let go, it goes to the closest one. */
export function nearestCorner(point: { x: number; y: number }, screen: { w: number; h: number }): Corner {
  const vertical = point.y < screen.h / 2 ? "top" : "bottom";
  const horizontal = point.x < screen.w / 2 ? "left" : "right";
  return `${vertical}-${horizontal}`;
}

export function parseCorner(value: string | undefined): Corner {
  return CORNERS.find((corner) => corner === value) ?? DEFAULT_CORNER;
}
