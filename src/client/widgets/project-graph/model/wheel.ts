/** How the wheel moved, in pixels; down and right are positive. */
export interface WheelDelta {
  x: number;
  y: number;
}

const SCROLLS: ReadonlySet<string> = new Set(["auto", "scroll"]);

/** Whether `box` scrolls by itself and still has room to go the way the wheel moved. */
function canScroll(box: Element, delta: WheelDelta): boolean {
  const style = getComputedStyle(box);
  const down = SCROLLS.has(style.overflowY) && box.scrollHeight > box.clientHeight && (delta.y > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight : delta.y < 0 && box.scrollTop > 0);
  const across = SCROLLS.has(style.overflowX) && box.scrollWidth > box.clientWidth && (delta.x > 0 ? box.scrollLeft + box.clientWidth < box.scrollWidth : delta.x < 0 && box.scrollLeft > 0);
  return down || across;
}

/**
 * Whether a wheel over `target` belongs to something inside the canvas rather than panning it:
 * a `data-scroll` panel always, a `data-scroll-overflow` box (a long memo) only while it overflows,
 * and any other scrolling box (a sia's description, a long list) while it can still scroll that way.
 */
export function keepsWheel(target: EventTarget | null, delta: WheelDelta = { x: 0, y: 0 }): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-scroll]")) return true;
  const box = target.closest("[data-scroll-overflow]");
  if (box !== null && box.scrollHeight > box.clientHeight) return true;
  const scrollsFrom = (element: Element | null): boolean => element !== null && (canScroll(element, delta) || scrollsFrom(element.parentElement));
  return scrollsFrom(target);
}
