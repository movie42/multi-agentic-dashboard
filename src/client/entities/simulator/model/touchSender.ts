import { SIMULATOR_TOUCH_LIMIT, type SimulatorTouch } from "@/common/simulator/types";

/**
 * Sends touches in the order they were made; what happens while one request is out goes together in the next. Of the
 * moves among them only the latest is kept: the simulator takes them slower than a hand makes them, and would go on
 * playing them after the hand let go.
 */
export function createTouchSender(post: (touches: SimulatorTouch[]) => Promise<void>, onError: (error: unknown) => void): (touch: SimulatorTouch) => void {
  const state: { waiting: SimulatorTouch[]; sending: boolean } = { waiting: [], sending: false };

  const flush = async (): Promise<void> => {
    if (state.waiting.length === 0) return;
    const touches = state.waiting.slice(0, SIMULATOR_TOUCH_LIMIT);
    state.waiting = state.waiting.slice(SIMULATOR_TOUCH_LIMIT);
    try {
      await post(touches);
    } catch (error) {
      state.waiting = [];
      onError(error);
    }
    return flush();
  };

  return (touch) => {
    const passed = touch.type === "move" && state.waiting.at(-1)?.type === "move";
    state.waiting = [...(passed ? state.waiting.slice(0, -1) : state.waiting), touch];
    if (state.sending) return;
    state.sending = true;
    void flush().finally(() => {
      state.sending = false;
    });
  };
}
