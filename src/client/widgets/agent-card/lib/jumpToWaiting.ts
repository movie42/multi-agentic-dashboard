const MARK_MS = 1_600;

/**
 * Brings the waiting question at `index` (top first, wrapping past the last) into view and marks it
 * for a moment, so pressing the notice again walks through every question still waiting.
 */
export function jumpToWaiting(card: HTMLElement | null, index: number): void {
  const waiting = [...(card?.querySelectorAll<HTMLElement>("[data-waiting-ask]") ?? [])];
  const target = waiting[index % Math.max(1, waiting.length)];
  if (!target) return;
  target.scrollIntoView({ block: "center", behavior: "smooth" });
  target.setAttribute("data-jumped", "");
  setTimeout(() => target.removeAttribute("data-jumped"), MARK_MS);
}
