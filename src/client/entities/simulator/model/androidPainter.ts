import type { PanelSize } from "@/common/simulator/types";
import type { Box } from "./androidBody";

export interface PaintTarget {
  canvas: HTMLCanvasElement;
  /** The part of the picture it shows, in shares. */
  picture: Box;
}

export interface AndroidPainter {
  /** The last picture as it came, to capture. */
  whole: HTMLCanvasElement;
  draw: (picture: VideoFrame) => void;
  /** Where pictures of this size go from now on; the last one is drawn again. */
  show: (size: PanelSize, targets: PaintTarget[]) => void;
}

/** Drawn larger than it shows, for a canvas zoomed in. The browser itself would drop thin lines when it shrinks a large picture this far. */
const SPARE = 2;

function fit(canvas: HTMLCanvasElement, width: number, height: number): void {
  // Setting it, even to what it is, clears the canvas.
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

/** Puts one video on the parts of a body that folds. */
export function createAndroidPainter(): AndroidPainter {
  const whole = document.createElement("canvas");
  // A new canvas is not empty in size, and would be captured as a blank picture.
  fit(whole, 0, 0);
  const state: { size: PanelSize; targets: PaintTarget[]; drawn: boolean } = { size: { width: 0, height: 0 }, targets: [], drawn: false };

  const paint = () => {
    // Just after a fold or a turn the picture is ahead of what is known of the body, and would be drawn askew.
    if (!state.drawn || whole.width !== state.size.width || whole.height !== state.size.height) return;
    state.targets.forEach(({ canvas, picture }) => {
      const [width, height] = [Math.round(picture.width * whole.width), Math.round(picture.height * whole.height)];
      const scale = canvas.clientWidth > 0 ? Math.min(1, (canvas.clientWidth * window.devicePixelRatio * SPARE) / width) : 1;
      fit(canvas, Math.round(width * scale), Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.imageSmoothingQuality = "high";
      context.drawImage(whole, Math.round(picture.x * whole.width), Math.round(picture.y * whole.height), width, height, 0, 0, canvas.width, canvas.height);
    });
  };

  return {
    whole,
    draw: (picture) => {
      fit(whole, picture.displayWidth, picture.displayHeight);
      whole.getContext("2d")?.drawImage(picture, 0, 0);
      state.drawn = true;
      paint();
    },
    show: (size, targets) => {
      state.size = size;
      state.targets = targets;
      paint();
    },
  };
}
