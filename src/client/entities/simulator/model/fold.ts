import type { ScreenRotation } from "@/common/simulator/rotation";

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

/** From how far the tilted half is seen, in widths of the device. */
export const VIEW_DISTANCE = 4;

/**
 * The place on the inner panel, in shares of its size, under a point of the picture whose lower half is tilted towards
 * the viewer. `aspect` is the panel's height over its width.
 */
export function unfolded({ x, y }: { x: number; y: number }, tilt: number, aspect: number): { x: number; y: number } {
  if (tilt === 0 || y <= 0.5) return { x, y };
  const radians = (tilt * Math.PI) / 180;
  const seen = (y - 0.5) * aspect;
  const down = (seen * VIEW_DISTANCE) / (VIEW_DISTANCE * Math.cos(radians) + seen * Math.sin(radians));
  const across = ((x - 0.5) * (VIEW_DISTANCE - down * Math.sin(radians))) / VIEW_DISTANCE;
  return { x: Math.min(1, Math.max(0, 0.5 + across)), y: Math.min(1, 0.5 + down / aspect) };
}
