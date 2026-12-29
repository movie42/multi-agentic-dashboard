import { SKETCH_CAPTURE_LIMIT } from "@/common/sketch/schema";
import type { ScreenCapture, SketchItem } from "@/common/sketch/types";

/** The boards with the capture on the first card that shows the device; null when none does. */
export function keepCapture(boards: Record<string, SketchItem[]>, udid: string, capture: ScreenCapture): Record<string, SketchItem[]> | null {
  const shows = (item: SketchItem) => item.kind === "simulator" && item.device?.udid === udid;
  const key = Object.keys(boards).find((name) => boards[name]?.some(shows));
  const items = key === undefined ? undefined : boards[key];
  if (key === undefined || !items) return null;
  const first = items.find(shows);
  return {
    ...boards,
    [key]: items.map((item) => (item === first && item.kind === "simulator" ? { ...item, captures: [...(item.captures ?? []), capture].slice(-SKETCH_CAPTURE_LIMIT) } : item)),
  };
}
