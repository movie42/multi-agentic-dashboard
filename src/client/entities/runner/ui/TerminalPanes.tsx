"use client";

import type { ReactNode } from "react";
import { paneRects, type DividerRect, type PaneLayout } from "../lib/paneTree";

interface TerminalPanesProps {
  layout: PaneLayout;
  renderPane: (sessionId: string) => ReactNode;
  onFocus: (sessionId: string) => void;
  onResize: (path: readonly number[], ratio: number) => void;
}

const KEY_STEP = 0.05;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Positions come from the layout at run time, so they go in as custom properties the classes read. */
function placeAt(element: HTMLElement | null, { left, top, right, bottom }: Box): void {
  if (!element) return;
  element.style.setProperty("--pane-left", String(left));
  element.style.setProperty("--pane-top", String(top));
  element.style.setProperty("--pane-width", String(right - left));
  element.style.setProperty("--pane-height", String(bottom - top));
}

const PLACED = "absolute left-[calc(var(--pane-left)*100%)] top-[calc(var(--pane-top)*100%)] w-[calc(var(--pane-width)*100%)] h-[calc(var(--pane-height)*100%)]";

function ratioOf(divider: DividerRect, share: number): number {
  const [start, end] = divider.direction === "row" ? [divider.left, divider.right] : [divider.top, divider.bottom];
  return (share - start) / (end - start);
}

interface DividerProps {
  divider: DividerRect;
  onResize: (path: readonly number[], ratio: number) => void;
}

function Divider({ divider, onResize }: DividerProps) {
  const row = divider.direction === "row";
  const line: Box = row
    ? { left: divider.at, top: divider.top, right: divider.at, bottom: divider.bottom }
    : { left: divider.left, top: divider.at, right: divider.right, bottom: divider.at };

  const dragTo = (event: React.PointerEvent<HTMLDivElement>) => {
    const area = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!area || area.width === 0 || area.height === 0) return;
    const share = row ? (event.clientX - area.left) / area.width : (event.clientY - area.top) / area.height;
    onResize(divider.path, ratioOf(divider, share));
  };

  return (
    <div
      ref={(element) => placeAt(element, line)}
      role="separator"
      tabIndex={0}
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label="칸 크기 조절"
      onPointerDown={(event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event: React.PointerEvent<HTMLDivElement>) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) dragTo(event);
      }}
      onPointerUp={(event: React.PointerEvent<HTMLDivElement>) => event.currentTarget.releasePointerCapture(event.pointerId)}
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        const step = { ArrowLeft: -KEY_STEP, ArrowUp: -KEY_STEP, ArrowRight: KEY_STEP, ArrowDown: KEY_STEP }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        onResize(divider.path, Math.round((ratioOf(divider, divider.at) + step) * 100) / 100);
      }}
      className={`${PLACED} group z-10 flex touch-none justify-center outline-none ${
        row ? "-ml-1 w-2! cursor-col-resize" : "-mt-1 h-2! cursor-row-resize flex-col"
      }`}
    >
      <div className={`bg-hair transition-colors group-hover:bg-focus group-focus-visible:bg-focus ${row ? "h-full w-px" : "h-px w-full"}`} />
    </div>
  );
}

/**
 * Every pane stays a direct child keyed by its session, so splitting or closing a neighbour moves a
 * terminal without remounting it (which would reopen its socket and redraw the screen).
 */
export function TerminalPanes({ layout, renderPane, onFocus, onResize }: TerminalPanesProps) {
  const { panes, dividers } = paneRects(layout.tree);
  const several = panes.length > 1;
  const whole: Box = { left: 0, top: 0, right: 1, bottom: 1 };

  return (
    <div className="relative h-full min-h-0 w-full">
      {panes.map((pane) => {
        const focused = pane.sessionId === layout.focusId;
        const hidden = layout.zoomedId !== null && layout.zoomedId !== pane.sessionId;
        return (
          <div
            key={pane.sessionId}
            ref={(element) => placeAt(element, layout.zoomedId === pane.sessionId ? whole : pane)}
            data-pane={pane.sessionId}
            data-focused={focused}
            onPointerDownCapture={() => onFocus(pane.sessionId)}
            onFocusCapture={() => {
              if (!focused) onFocus(pane.sessionId);
            }}
            className={`${PLACED} p-0.5 ${hidden ? "hidden" : ""}`}
          >
            <div
              className={`h-full w-full rounded-[12px] transition-opacity ${
                several && focused ? "outline-1 outline-focus" : ""
              } ${several && !focused ? "opacity-70" : ""}`}
            >
              {renderPane(pane.sessionId)}
            </div>
          </div>
        );
      })}
      {layout.zoomedId === null && dividers.map((divider) => <Divider key={divider.path.join(".") || "root"} divider={divider} onResize={onResize} />)}
    </div>
  );
}
