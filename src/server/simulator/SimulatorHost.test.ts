import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SimulatorTouch } from "@/common/simulator/types";
import { fakeExecFile } from "@/server/shared/fakes";
import { type ScreenHelper, SimulatorHost } from "./SimulatorHost";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const DUO = "14DA8C4C-BA80-4676-B918-B589C1F642EC";
const IDLE_MS = 1000;

const devices = {
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
      { udid: PHONE, name: "iPhone 18 Pro", state: "Booted" },
      { udid: DUO, name: "iPhone Duo", state: "Booted" },
      { udid: "7D7B7D79-D723-4541-9BD0-78CA1A183703", name: "iPhone 17", state: "Shutdown" },
    ],
    "com.apple.CoreSimulator.SimRuntime.watchOS-27-2": [{ udid: "AAAAAAAA-D723-4541-9BD0-78CA1A183703", name: "Apple Watch", state: "Booted" }],
  },
};

function setup() {
  const helpers: { udid: string; touches: SimulatorTouch[]; stopped: boolean; crash: () => void }[] = [];
  const launch = vi.fn(async (udid: string): Promise<ScreenHelper> => {
    const exit = Promise.withResolvers<void>();
    const helper = { udid, touches: [] as SimulatorTouch[], stopped: false, crash: () => exit.resolve() };
    helpers.push(helper);
    return {
      streamUrl: `http://127.0.0.1:1/${udid}/${helpers.length}`,
      rotation: async () => 90,
      touch: async (touches) => void helper.touches.push(...touches),
      stop: () => {
        helper.stopped = true;
        exit.resolve();
      },
      exited: exit.promise,
    };
  });
  const repair = vi.fn(async () => {});
  const execFile = fakeExecFile(({ args }) => {
    if (args.includes("list")) return JSON.stringify(devices);
    return `com.apple.coredevice.dtuhidd.active ${args.includes(DUO) ? 1 : 0}\n`;
  });
  return { host: new SimulatorHost({ execFile, launch, repair, idleMs: IDLE_MS }), helpers, launch, repair };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("SimulatorHost", () => {
  it("lists the booted iOS simulators and tells which ones lost touch input", async () => {
    expect(await setup().host.list()).toEqual([
      { udid: PHONE, name: "iPhone 18 Pro", touchBlocked: false },
      { udid: DUO, name: "iPhone Duo", touchBlocked: true },
    ]);
  });

  it("still lists the others when one simulator does not answer about its touch input", async () => {
    const execFile = fakeExecFile(({ args }) => {
      if (args.includes("list")) return JSON.stringify(devices);
      if (args.includes(DUO)) throw new Error("timed out");
      return "com.apple.coredevice.dtuhidd.active 0\n";
    });
    const host = new SimulatorHost({ execFile, launch: vi.fn(), repair: vi.fn() });
    expect((await host.list()).map(({ udid, touchBlocked }) => [udid, touchBlocked])).toEqual([
      [PHONE, false],
      [DUO, false],
    ]);
  });

  it("refuses to show a simulator that is not booted", async () => {
    const { host, launch } = setup();
    await expect(host.view("7D7B7D79-D723-4541-9BD0-78CA1A183703")).rejects.toThrow("켜져 있지 않은 시뮬레이터예요");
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

  it("tells how the shown screen is turned, and nothing for one that is not shown", async () => {
    const { host } = setup();
    expect(await host.rotation(DUO)).toBe(0);
    await host.view(DUO);
    expect(await host.rotation(DUO)).toBe(90);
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
