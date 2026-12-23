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

export type AimTarget = { kind: "session"; id: string } | { kind: "box"; id: string } | { kind: "projects"; repos: string[] } | { kind: "view"; view: Viewport };

export interface CanvasAim {
  canvas: string;
  target: AimTarget;
  comeBack: boolean;
}

interface CanvasAimState {
  pending: CanvasAim | null;
  returnTo: { canvas: string; view: Viewport; at: AimTarget } | null;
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
    returnTo: pending?.comeBack ? { canvas: pending.canvas, view: returnTo?.canvas === pending.canvas ? returnTo.view : before, at: pending.target } : returnTo,
  }));
}

export function returnFromAim(canvas: string): void {
  useCanvasAimStore.setState(({ pending, returnTo }) =>
    returnTo?.canvas === canvas ? { pending: { canvas: returnTo.canvas, target: { kind: "view", view: returnTo.view }, comeBack: false }, returnTo: null } : { pending, returnTo },
  );
}

export function focusedBox({ returnTo }: Pick<CanvasAimState, "returnTo">, canvas: string): string | null {
  return returnTo?.canvas === canvas && returnTo.at.kind === "box" ? returnTo.at.id : null;
}

export function toggleBoxAim(canvas: string, id: string): void {
  if (focusedBox(useCanvasAimStore.getState(), canvas) === id) returnFromAim(canvas);
  else requestAim(canvas, { kind: "box", id }, { comeBack: true });
}

export function forgetReturn(): void {
  if (useCanvasAimStore.getState().returnTo) useCanvasAimStore.setState({ returnTo: null });
}
