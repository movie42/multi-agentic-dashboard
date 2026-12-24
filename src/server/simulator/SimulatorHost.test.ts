import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SimulatorTouch } from "@/common/simulator/types";
import { fakeExecFile } from "@/server/shared/fakes";
import { type ScreenHelper, SimulatorHost } from "./SimulatorHost";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const DUO = "14DA8C4C-BA80-4676-B918-B589C1F642EC";
const OFF = "7D7B7D79-D723-4541-9BD0-78CA1A183703";
const IDLE_MS = 1000;

const devices = {
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
      { udid: PHONE, name: "iPhone 18 Pro", state: "Booted" },
      { udid: DUO, name: "iPhone Duo", state: "Booted", deviceTypeIdentifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-Duo" },
      { udid: OFF, name: "iPhone 17", state: "Shutdown" },
    ],
    "com.apple.CoreSimulator.SimRuntime.watchOS-27-2": [{ udid: "AAAAAAAA-D723-4541-9BD0-78CA1A183703", name: "Apple Watch", state: "Booted" }],
  },
};

function setup() {
  const helpers: { udid: string; touches: SimulatorTouch[]; folds: number[]; stopped: boolean; crash: () => void }[] = [];
  const launch = vi.fn<(udid: string, device: { folds: boolean }) => Promise<ScreenHelper>>(async (udid) => {
    const exit = Promise.withResolvers<void>();
    const helper = { udid, touches: [] as SimulatorTouch[], folds: [] as number[], stopped: false, crash: () => exit.resolve() };
    helpers.push(helper);
    return {
      streamUrl: `http://127.0.0.1:1/${udid}/${helpers.length}`,
      shape: async () => ({ rotation: 90, width: 2007, height: 2853, hinge: 180 }),
      fold: async (degrees) => void helper.folds.push(degrees),
      touch: async (touches) => void helper.touches.push(...touches),
      stop: () => {
        helper.stopped = true;
        exit.resolve();
      },
      exited: exit.promise,
    };
  });
  const repair = vi.fn(async () => {});
  const drawBezel = vi.fn(async () => null);
  const execFile = fakeExecFile(({ args }) => {
    if (args.includes("list")) return JSON.stringify(devices);
    return `com.apple.coredevice.dtuhidd.active ${args.includes(DUO) ? 1 : 0}\n`;
  });
  return { host: new SimulatorHost({ execFile, launch, repair, drawBezel, idleMs: IDLE_MS }), helpers, launch, repair, drawBezel };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("SimulatorHost", () => {
  it("lists the iOS simulators, booted ones first, and tells which ones lost touch input", async () => {
    expect(await setup().host.list()).toEqual([
      { udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: false },
      { udid: DUO, name: "iPhone Duo", os: "iOS 27.2", booted: true, touchBlocked: true },
      { udid: OFF, name: "iPhone 17", os: "iOS 27.2", booted: false, touchBlocked: false },
    ]);
  });

  it("draws a device's body once per panel, and again after drawing failed", async () => {
    const { host, drawBezel } = setup();
    const inner = { width: 2007, height: 2853 };
    drawBezel.mockRejectedValueOnce(new Error("busy"));
    await expect(host.bezel(DUO, inner)).rejects.toThrow("busy");
    await host.bezel(DUO, inner);
    await host.bezel(DUO, inner);
    expect(drawBezel).toHaveBeenCalledTimes(2);
    expect(drawBezel).toHaveBeenLastCalledWith("com.apple.CoreSimulator.SimDeviceType.iPhone-Duo", inner);
    await host.bezel(DUO, { width: 1398, height: 2034 });
    expect(drawBezel).toHaveBeenCalledTimes(3);
  });

  it("boots one that is off without a window and takes touch back once Device Hub took it", async () => {
    const steps: string[] = [];
    const taken = { asked: 0 };
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return "1\n";
      if (args.includes("list")) return JSON.stringify(devices);
      if (args.includes("notifyutil")) return `com.apple.coredevice.dtuhidd.active ${(taken.asked += 1) > 2 ? 1 : 0}\n`;
      steps.push(args.slice(1).join(" "));
      return "";
    });
    const host = new SimulatorHost({ execFile, drawBezel: vi.fn(), launch: vi.fn(), repair: async (udid) => void steps.push(`repair ${udid}`) });
    const booted = host.boot(OFF);
    await vi.advanceTimersByTimeAsync(10_000);
    await booted;
    expect(steps).toEqual([`boot ${OFF}`, `bootstatus ${OFF}`, `repair ${OFF}`]);
  });

  it("boots once for two windows, and shows the screen only after touch is back", async () => {
    const order: string[] = [];
    const state = { booted: false };
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return "1\n";
      if (args.includes("list")) {
        const phones = devices.devices["com.apple.CoreSimulator.SimRuntime.iOS-27-2"].map((entry) => (entry.udid === OFF && state.booted ? { ...entry, state: "Booted" } : entry));
        return JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-27-2": phones } });
      }
      if (args.includes("notifyutil")) return "com.apple.coredevice.dtuhidd.active 1\n";
      if (args.includes("boot")) state.booted = true;
      order.push(args[1] ?? "");
      return "";
    });
    const helper: ScreenHelper = { streamUrl: "screen", touch: async () => undefined, shape: async () => ({ rotation: 0, width: 1, height: 1 }), fold: async () => undefined, stop: () => undefined, exited: new Promise(() => undefined) };
    const launch = async () => {
      order.push("launch");
      return helper;
    };
    const host = new SimulatorHost({ execFile, drawBezel: vi.fn(), launch, repair: async () => void order.push("repair") });
    const boots = [host.boot(OFF), host.boot(OFF)];
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([...boots, host.view(OFF)]);
    expect(order).toEqual(["boot", "bootstatus", "repair", "launch"]);
  });

  it("does not wait for Device Hub to take touch while Device Hub is closed", async () => {
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return new Error("exit 1");
      if (args.includes("list")) return JSON.stringify(devices);
      return "com.apple.coredevice.dtuhidd.active 0\n";
    });
    const repair = vi.fn();
    // Resolves with the timers never moved.
    await new SimulatorHost({ execFile, drawBezel: vi.fn(), launch: vi.fn(), repair }).boot(OFF);
    expect(repair).not.toHaveBeenCalled();
  });

  it("tries again when a busy Mac is too slow to give touch back, and boots even if it never does", async () => {
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return "1\n";
      if (args.includes("list")) return JSON.stringify(devices);
      return "com.apple.coredevice.dtuhidd.active 1\n";
    });
    const repair = vi.fn(async () => {});
    repair.mockRejectedValueOnce(new Error("timed out"));
    const host = new SimulatorHost({ execFile, drawBezel: vi.fn(), launch: vi.fn(), repair });
    await host.boot(OFF);
    expect(repair).toHaveBeenCalledTimes(2);
    repair.mockRejectedValue(new Error("timed out"));
    await expect(host.boot(OFF)).resolves.toBeUndefined();
  });

  it("closes no app when it is asked to boot one that is already on", async () => {
    const { host, repair } = setup();
    await host.boot(DUO);
    expect(repair).not.toHaveBeenCalled();
  });

  it("tells the helper which simulator folds", async () => {
    const { host, launch } = setup();
    await host.view(PHONE);
    await host.view(DUO);
    expect(launch.mock.calls).toEqual([
      [PHONE, { folds: false }],
      [DUO, { folds: true }],
    ]);
  });

  it("still lists the others when one simulator does not answer about its touch input", async () => {
    const execFile = fakeExecFile(({ args }) => {
      if (args.includes("list")) return JSON.stringify(devices);
      if (args.includes(DUO)) throw new Error("timed out");
      return "com.apple.coredevice.dtuhidd.active 0\n";
    });
    const host = new SimulatorHost({ execFile, drawBezel: vi.fn(), launch: vi.fn(), repair: vi.fn() });
    expect((await host.list()).map(({ udid, touchBlocked }) => [udid, touchBlocked])).toEqual([
      [PHONE, false],
      [DUO, false],
      [OFF, false],
    ]);
  });

  it("refuses to show a simulator that is not booted", async () => {
    const { host, launch } = setup();
    await expect(host.view(OFF)).rejects.toThrow("켜져 있지 않은 시뮬레이터예요");
    expect(launch).not.toHaveBeenCalled();
  });

  it("shares one helper between two viewers of the same simulator", async () => {
    const { host, launch } = setup();
    const [first, second] = await Promise.all([host.view(PHONE), host.view(PHONE)]);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(first.streamUrl).toBe(second.streamUrl);
  });

  it("stops the helper a while after the last viewer closes", async () => {
    const { host, helpers } = setup();
    const first = await host.view(PHONE);
    const second = await host.view(PHONE);
    first.close();
    first.close();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(helpers[0]?.stopped).toBe(false);
    second.close();
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(helpers[0]?.stopped).toBe(true);
  });

  it("keeps the helper when a viewer comes back before that", async () => {
    const { host, helpers, launch } = setup();
    (await host.view(PHONE)).close();
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2);
    await host.view(PHONE);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(helpers[0]?.stopped).toBe(false);
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it("starts a new helper after one crashed or failed to start", async () => {
    const { host, helpers, launch } = setup();
    await host.view(PHONE);
    helpers[0]?.crash();
    await vi.advanceTimersByTimeAsync(0);
    await host.view(PHONE);
    expect(launch).toHaveBeenCalledTimes(2);

    launch.mockRejectedValueOnce(new Error("no display"));
    await expect(host.view(DUO)).rejects.toThrow("no display");
    await host.view(DUO);
    expect(launch).toHaveBeenCalledTimes(4);
  });

  it("passes touches to the simulator being shown, in order", async () => {
    const { host, helpers } = setup();
    await host.view(PHONE);
    const touches: SimulatorTouch[] = [{ type: "begin", x: 0.1, y: 0.2 }, { type: "end", x: 0.1, y: 0.2 }];
    await host.touch(PHONE, touches);
    expect(helpers[0]?.touches).toEqual(touches);
    await expect(host.touch(DUO, touches)).rejects.toThrow("화면이 열려 있지 않아요");
  });

  it("keeps the helper while a page asks for the screen's shape, though it streams nothing", async () => {
    const { host, helpers, launch } = setup();
    expect(await host.shape(DUO)).toEqual({ rotation: 90, width: 2007, height: 2853, hinge: 180 });
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2);
    await host.shape(DUO);
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2);
    expect(helpers[0]?.stopped).toBe(false);
    expect(launch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(helpers[0]?.stopped).toBe(true);
  });

  it("folds the simulator being shown", async () => {
    const { host, helpers } = setup();
    await host.view(DUO);
    await host.fold(DUO, 0);
    expect(helpers[0]?.folds).toEqual([0]);
  });

  it("restarts the helper around a touch repair", async () => {
    const { host, helpers, repair } = setup();
    await host.view(DUO);
    await host.repairTouch(DUO);
    expect(repair).toHaveBeenCalledWith(DUO);
    expect(helpers[0]?.stopped).toBe(true);
  });

  it("stops every helper when the server ends", async () => {
    const { host, helpers } = setup();
    await host.view(PHONE);
    await host.view(DUO);
    host.stopAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(helpers.map((helper) => helper.stopped)).toEqual([true, true]);
  });
});
