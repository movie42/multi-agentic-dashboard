import { create } from "zustand";

/** A card another screen asked the to-do board to open, such as a chip on a canvas box. */
const useCardRequest = create<{ cardId: string | null }>(() => ({ cardId: null }));

export function requestTodoCard(cardId: string): void {
  useCardRequest.setState({ cardId });
}

/** Read once by the to-do board when it opens; the request is cleared so it does not open again later. */
export function takeTodoCardRequest(): string | null {
  const { cardId } = useCardRequest.getState();
  if (cardId) useCardRequest.setState({ cardId: null });
  return cardId;
}
