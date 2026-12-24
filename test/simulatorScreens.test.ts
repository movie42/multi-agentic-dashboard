import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { SimulatorScreens } from "../desktop/simulatorScreens.mjs";

const DUO = "14DA8C4C-BA80-4676-B918-B589C1F642EC";
const COVER = { width: 1398, height: 2034 };
const INNER = { width: 2007, height: 2853 };

function setup(displays = 2) {
  const state = { displays, seed: 1, onFrame: () => undefined as void, stopped: 0, released: 0 };
  const native = {
    start: vi.fn((_udid: string, onFrame: () => void) => {
      state.onFrame = onFrame;
      return state.displays;
    }),
    stop: () => void (state.stopped += 1),
    surfaces: () => [INNER, COVER].map((size, index) => ({ ...size, id: index, seed: state.seed, handle: index })),
    release: () => void (state.released += 1),
  };
  const painted: { target: string; udid: string; width: number }[] = [];
  const paints: (() => void)[] = [];
  const paint = async (target: string, udid: string, surface: { width: number }) => {
    painted.push({ target, udid, width: surface.width });
    await new Promise<void>((resolve) => paints.push(resolve));
  };
  return { screens: new SimulatorScreens({ native, paint }), state, native, painted, finish: async () => { paints.splice(0).forEach((done) => done()); await vi.advanceTimersByTimeAsync(0); } };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("SimulatorScreens", () => {
  it("paints the panel in use at once, and the other one after a fold", async () => {
    const { screens, painted, finish } = setup();
    screens.watch("window", DUO, INNER);
    await finish();
    screens.watch("window", DUO, COVER);
    await finish();
    expect(painted.map(({ width }) => width)).toEqual([2007, 1398]);
  });

  it("skips to the newest frame when the window is slower than the simulator, and never repeats one", async () => {
    const { screens, state, painted, finish } = setup();
    screens.watch("window", DUO, INNER);
    for (const seed of [2, 3, 4]) {
      state.seed = seed;
      state.onFrame();
    }
    await finish();
    expect(painted).toHaveLength(2);
    await finish();
    state.onFrame();
    await finish();
    expect(painted).toHaveLength(2);
  });

  it("gives back every surface it took", async () => {
    const { screens, state, finish } = setup();
    screens.watch("window", DUO, INNER);
    await finish();
    expect(state.released).toBe(2);
  });

  it("listens once for two windows and stops with the last", async () => {
    const { screens, state, native, painted, finish } = setup();
    screens.watch("a", DUO, INNER);
    screens.watch("b", DUO, INNER);
    await finish();
    expect(painted.map(({ target }) => target)).toEqual(["a", "b"]);
    expect(native.start).toHaveBeenCalledTimes(1);
    screens.unwatch("a", DUO);
    expect(state.stopped).toBe(0);
    screens.drop("b");
    expect(state.stopped).toBe(1);
  });

  it("keeps trying while the simulator has no display yet", async () => {
    const { screens, state, native, painted } = setup(0);
    screens.watch("window", DUO, INNER);
    await vi.advanceTimersByTimeAsync(600);
    state.displays = 2;
    await vi.advanceTimersByTimeAsync(600);
    expect(painted).toHaveLength(1);
    const tries = native.start.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(native.start).toHaveBeenCalledTimes(tries);
  });

  it("paints a still picture again when the first try failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { native } = setup();
    const paint = vi.fn(async () => undefined).mockRejectedValueOnce(new Error("timed out"));
    new SimulatorScreens({ native, paint }).watch("window", DUO, INNER);
    await vi.advanceTimersByTimeAsync(600);
    expect(paint).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it("paints a still picture again for a screen that was opened anew", async () => {
    const { screens, painted, finish } = setup();
    screens.watch("window", DUO, INNER);
    await finish();
    screens.watch("window", DUO, INNER);
    await finish();
    expect(painted).toHaveLength(2);
  });
});
