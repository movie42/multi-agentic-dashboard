import { create } from "zustand";

/** A card another screen asked the to-do board to open, such as a chip on a canvas box. */
const useCardRequest = create<{ cardId: string | null }>(() => ({ cardId: null }));

export function requestTodoCard(cardId: string): void {
  useCardRequest.setState({ cardId });
}

/** Read by the to-do board when it opens. */
export function peekTodoCardRequest(): string | null {
  return useCardRequest.getState().cardId;
}

/** Cleared once the board has mounted with it, so it does not open again later. */
export function clearTodoCardRequest(): void {
  useCardRequest.setState({ cardId: null });
}
