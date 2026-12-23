import { create } from "zustand";
import { clampZoom, type Viewport } from "./canvasState";
import type { Rect, Size } from "./layout";

export const FIT_MARGIN = 64;
const READABLE_ZOOM = 0.8;

export interface ScreenInset {
  side: number;
  top: number;
  bottom: number;
}

const freeSpace = (screen: Size, inset: ScreenInset): Size => ({ w: screen.w - inset.side * 2, h: screen.h - inset.top - inset.bottom });

const zoomInside = (rect: Rect, free: Size, largest: number) => clampZoom(Math.min(largest, free.w / rect.w, free.h / rect.h));

export function fitView(rect: Rect, screen: Size, inset: ScreenInset): Viewport {
  const free = freeSpace(screen, inset);
  const zoom = zoomInside(rect, free, 1);
  return {
    zoom,
    x: (screen.w - rect.w * zoom) / 2 - rect.x * zoom,
    y: inset.top + Math.max(0, (free.h - rect.h * zoom) / 2) - rect.y * zoom,
  };
}

export function centerView(rect: Rect, screen: Size, inset: ScreenInset, zoomNow: number): Viewport {
  const free = freeSpace(screen, inset);
  const zoom = zoomInside(rect, free, Math.max(zoomNow, READABLE_ZOOM));
  return {
    zoom,
    x: screen.w / 2 - (rect.x + rect.w / 2) * zoom,
    y: inset.top + free.h / 2 - (rect.y + rect.h / 2) * zoom,
  };
}

export type AimTarget = { kind: "session"; id: string } | { kind: "projects"; repos: string[] } | { kind: "view"; view: Viewport };

export interface CanvasAim {
  canvas: string;
  target: AimTarget;
  comeBack: boolean;
}

interface CanvasAimState {
  pending: CanvasAim | null;
  returnTo: { canvas: string; view: Viewport } | null;
}

export const useCanvasAimStore = create<CanvasAimState>()(() => ({ pending: null, returnTo: null }));

export function requestAim(canvas: string, target: AimTarget, { comeBack = false }: { comeBack?: boolean } = {}): void {
  useCanvasAimStore.setState({ pending: { canvas, target, comeBack } });
}

export function dropAim(): void {
  useCanvasAimStore.setState({ pending: null });
}

export function takeAim(before: Viewport): void {
  useCanvasAimStore.setState(({ pending, returnTo }) => ({
    pending: null,
    returnTo: pending?.comeBack ? (returnTo ?? { canvas: pending.canvas, view: before }) : returnTo,
  }));
}

export function returnFromAim(): void {
  useCanvasAimStore.setState(({ pending, returnTo }) =>
    returnTo ? { pending: { canvas: returnTo.canvas, target: { kind: "view", view: returnTo.view }, comeBack: false }, returnTo: null } : { pending, returnTo },
  );
}

export function forgetReturn(): void {
  useCanvasAimStore.setState({ returnTo: null });
}
