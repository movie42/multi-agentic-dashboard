import type { SimulatorScroll } from "@/common/simulator/types";

/** Sends wheel steps; the ones made while a request is out go together as one in the next. */
export function createScrollSender(post: (scroll: SimulatorScroll) => Promise<void>, onError: (error: unknown) => void): (scroll: SimulatorScroll) => void {
  const state: { waiting: SimulatorScroll | null; sending: boolean } = { waiting: null, sending: false };

  const flush = async (): Promise<void> => {
    const scroll = state.waiting;
    if (!scroll) return;
    state.waiting = null;
    try {
      await post(scroll);
    } catch (error) {
      state.waiting = null;
      onError(error);
    }
    return flush();
  };

  return (scroll) => {
    const { waiting } = state;
    state.waiting = waiting ? { ...scroll, dx: waiting.dx + scroll.dx, dy: waiting.dy + scroll.dy } : scroll;
    if (state.sending) return;
    state.sending = true;
    void flush().finally(() => {
      state.sending = false;
    });
  };
}
