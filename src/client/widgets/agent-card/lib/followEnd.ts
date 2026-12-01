import { isNotice, messageIn } from "@/common/bots/thread";
import type { ActivityStep } from "@/common/sessions/types";

/** The reader counts as at the end while the chat's scroller is this close to its bottom. */
export const AT_END_PX = 48;

/** What scrolls the chat: the nearest scrolling box around it, or the page itself. */
function scrollingParent(element: HTMLElement | null): HTMLElement | null {
  if (!element) return null;
  const overflow = getComputedStyle(element).overflowY;
  return overflow === "auto" || overflow === "scroll" ? element : scrollingParent(element.parentElement);
}

export function scrollerOf(element: HTMLElement): HTMLElement {
  const page = document.scrollingElement instanceof HTMLElement ? document.scrollingElement : document.documentElement;
  return scrollingParent(element.parentElement) ?? page;
}

export function distanceFromEnd(scroller: HTMLElement): number {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
}

export function scrollToEnd(scroller: HTMLElement): void {
  scroller.scrollTop = scroller.scrollHeight;
}

/** Enough of a chat to tell whether rows were added since the last look, and whether the person sent one. */
export interface ChatMark {
  count: number;
  lastId: string | null;
  /** The last message the person typed themselves, queued ones included. */
  lastPersonId: string | null;
}

function typedByPerson(step: ActivityStep): boolean {
  if (step.kind !== "prompt") return false;
  const carried = messageIn(step.text);
  return carried !== null && !isNotice(carried);
}

export function chatMark(steps: readonly ActivityStep[]): ChatMark {
  return { count: steps.length, lastId: steps.at(-1)?.id ?? null, lastPersonId: steps.findLast(typedByPerson)?.id ?? null };
}

export type FollowMove = "end" | "unseen" | "stay";

/**
 * What a chat does when its rows change: the first draw and the person's own message go to the end, new rows
 * follow only a reader already at the end, and a reader above keeps their place with a note that more came.
 */
export function followMove(before: ChatMark | null, after: ChatMark, atEnd: boolean): FollowMove {
  if (before === null) return "end";
  if (after.lastPersonId !== null && after.lastPersonId !== before.lastPersonId) return "end";
  const grew = after.count > before.count || after.lastId !== before.lastId;
  if (!grew) return "stay";
  return atEnd ? "end" : "unseen";
}
