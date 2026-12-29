import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SimulatorTouch } from "@/common/simulator/types";
import { fakeExecFile } from "@/server/shared/fakes";
import type { ExecFileFn } from "@/server/shared/ports";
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

const NONE_OFF = { read: async () => [], update: async () => [] };

const listing = (state: string) =>
  JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [{ udid: OFF, name: "iPhone 17", state }] } });

function setup() {
  const helpers: { udid: string; touches: SimulatorTouch[]; folds: number[]; stopped: boolean; frozen: boolean; recorded: number; crash: () => void }[] = [];
  const launch = vi.fn<(udid: string, device: { folds: boolean }) => Promise<ScreenHelper>>(async (udid) => {
    const exit = Promise.withResolvers<void>();
    const helper = { udid, touches: [] as SimulatorTouch[], folds: [] as number[], stopped: false, frozen: false, recorded: 0, crash: () => exit.resolve() };
    helpers.push(helper);
    return {
      streamUrl: `http://127.0.0.1:1/${udid}/${helpers.length}`,
      bodyUrl: "body",
      shape: async () => ({ rotation: 90, width: 2007, height: 2853, hinge: 180 }),
      fold: async (degrees) => void helper.folds.push(degrees),
      press: async () => {},
      scroll: async () => {},
      turn: async () => {},
      startRecording: async () => void (helper.recorded += 1),
      frozen: async () => helper.frozen,
      stopRecording: async () => 12,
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
  return { host: new SimulatorHost({ keptOff: NONE_OFF, execFile, launch, repair, drawBezel, takeScenes: vi.fn(), idleMs: IDLE_MS }), helpers, launch, repair, drawBezel };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("SimulatorHost", () => {
  it("lists the iOS simulators, booted ones first, and tells which ones lost touch input", async () => {
    expect(await setup().host.list()).toEqual([
      { udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: false, keptOff: false },
      { udid: DUO, name: "iPhone Duo", os: "iOS 27.2", booted: true, touchBlocked: true, keptOff: false },
      { udid: OFF, name: "iPhone 17", os: "iOS 27.2", booted: false, touchBlocked: false, keptOff: false },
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

  it("goes on recording while nobody looks, and lets the helper go once it is stopped", async () => {
    const { host, helpers } = setup();
    const view = await host.view(PHONE);
    await host.startRecording(PHONE);
    expect((await host.shape(PHONE)).recordingSince).toBe(Date.now());
    await expect(host.startRecording(PHONE)).rejects.toThrow("이미 녹화하고 있어요");
    view.close();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 5);
    expect(helpers[0]?.stopped).toBe(false);
    expect(await host.stopRecording(PHONE, "/tmp/a.mp4")).toBe(12);
    await vi.advanceTimersByTimeAsync(IDLE_MS + 1);
    expect(helpers[0]?.stopped).toBe(true);
  });

  it("forgets a recording whose simulator went off", async () => {
    const { host, helpers } = setup();
    await host.view(PHONE);
    await host.startRecording(PHONE);
    helpers[0]?.crash();
    await vi.advanceTimersByTimeAsync(0);
    expect((await host.shape(PHONE)).recordingSince).toBeUndefined();
    await expect(host.stopRecording(PHONE, "/tmp/a.mp4")).rejects.toThrow("녹화하고 있지 않아요");
  });

  describe("a screen whose pictures stopped coming", () => {
    it("gets a new helper by itself while it is looked at", async () => {
      const { host, helpers } = setup();
      await host.view(PHONE);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(helpers).toHaveLength(1);
      Object.assign(helpers[0] ?? {}, { frozen: true });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(helpers[0]?.stopped).toBe(true);
      await host.shape(PHONE);
      expect(helpers).toHaveLength(2);
    });

    it("is recorded by a new helper", async () => {
      const { host, helpers } = setup();
      await host.view(PHONE);
      Object.assign(helpers[0] ?? {}, { frozen: true });
      await host.startRecording(PHONE);
      expect(helpers.map(({ recorded }) => recorded)).toEqual([0, 1]);
      expect(await host.stopRecording(PHONE, "movie.mp4")).toBe(12);
    });

    it("keeps its helper until a recording under way is saved", async () => {
      const { host, helpers } = setup();
      await host.view(PHONE);
      await host.startRecording(PHONE);
      Object.assign(helpers[0] ?? {}, { frozen: true });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(helpers[0]?.stopped).toBe(false);
      expect(await host.stopRecording(PHONE, "movie.mp4")).toBe(12);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(helpers[0]?.stopped).toBe(true);
    });
  });

  describe("one a person turned off", () => {
    function turnedOff() {
      const phone = { state: "Booted" };
      const kept: string[][] = [];
      const commands: string[] = [];
      const execFile = fakeExecFile(({ file, args }) => {
        if (file === "pgrep") throw new Error("no match");
        if (args.includes("list")) return listing(phone.state);
        if (args.includes("notifyutil")) return "com.apple.coredevice.dtuhidd.active 0\n";
        commands.push(args.slice(1).join(" "));
        if (args.includes("boot")) phone.state = "Booted";
        if (args.includes("shutdown")) phone.state = "Shutdown";
        return "";
      });
      const keptOff = {
        read: async () => kept.at(-1) ?? [],
        update: async (work: (udids: string[]) => string[]) => {
          const next = work(kept.at(-1) ?? []);
          kept.push(next);
          return next;
        },
      };
      const open = () => new SimulatorHost({ execFile, keptOff, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair: vi.fn() });
      return { phone, commands, open };
    }

    it("is shut down and stays marked, also after the app starts anew", async () => {
      const { commands, open } = turnedOff();
      await open().shutDown(OFF);
      expect(commands).toEqual([`shutdown ${OFF}`]);
      expect(await open().list()).toMatchObject([{ udid: OFF, booted: false, keptOff: true }]);
    });

    it("is no longer marked once it was turned on here or elsewhere", async () => {
      const { phone, open } = turnedOff();
      const host = open();
      await host.shutDown(OFF);
      const booted = host.boot(OFF);
      await vi.advanceTimersByTimeAsync(5000);
      await booted;
      phone.state = "Shutdown";
      expect(await host.list()).toMatchObject([{ keptOff: false }]);
      await host.shutDown(OFF);
      phone.state = "Booted";
      await host.list();
      phone.state = "Shutdown";
      expect(await host.list()).toMatchObject([{ keptOff: false }]);
    });
  });

  describe("one that does not go off when asked", () => {
    function stubborn({ state = "Booted", afterForce = "Shutdown" } = {}) {
      const phone = { state, boots: 0 };
      const forced: string[][] = [];
      let kept: string[] = [];
      const execFile: ExecFileFn = async (file, args) => {
        if (file === "/usr/bin/pkill") {
          forced.push(args);
          phone.state = afterForce;
        }
        if (args.includes("list")) return { stdout: listing(phone.state), stderr: "" };
        if (args.includes("shutdown")) throw new Error("timed out");
        if (args.includes("boot")) {
          phone.state = "Booted";
          phone.boots += 1;
        }
        if (args.includes("bootstatus")) return new Promise<never>(() => undefined);
        return { stdout: "", stderr: "" };
      };
      const keptOff = { read: async () => kept, update: async (work: (udids: string[]) => string[]) => (kept = work(kept)) };
      return { phone, forced, host: new SimulatorHost({ execFile, keptOff, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair: vi.fn() }) };
    }

    it("is ended by force, that one alone", async () => {
      const { host, forced } = stubborn();
      const off = host.shutDown(OFF);
      await vi.advanceTimersByTimeAsync(60_000);
      await off;
      expect(forced).toEqual([["-KILL", "-f", `^launchd_sim .*/${OFF}/`]]);
      expect(await host.list()).toMatchObject([{ booted: false, keptOff: true }]);
    });

    it("says so when even that does not help, and is not marked as off", async () => {
      const { host } = stubborn({ afterForce: "Booted" });
      const failed = expect(host.shutDown(OFF)).rejects.toThrow("시뮬레이터를 끄지 못했어요");
      await vi.advanceTimersByTimeAsync(60_000);
      await failed;
      expect(await host.list()).toMatchObject([{ booted: true, keptOff: false }]);
    });

    it("is turned off while it is stuck booting, and does not boot again", async () => {
      const { host, phone } = stubborn({ state: "Shutdown" });
      const failed = expect(host.boot(OFF)).rejects.toThrow("켜는 동안 껐어요");
      await vi.advanceTimersByTimeAsync(3000);
      expect(await host.list()).toMatchObject([{ booted: false, busy: true }]);
      const off = host.shutDown(OFF);
      await vi.advanceTimersByTimeAsync(60_000);
      await Promise.all([off, failed]);
      expect(phone).toEqual({ state: "Shutdown", boots: 1 });
    });
  });

  it("boots one that is off without a window and takes touch back once Device Hub took it", async () => {
    const steps: string[] = [];
    const taken = { asked: 0 };
    const phone = { state: "Shutdown" };
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return "1\n";
      if (args.includes("list")) return listing(phone.state);
      if (args.includes("boot")) phone.state = "Booted";
      if (args.includes("notifyutil")) return `com.apple.coredevice.dtuhidd.active ${(taken.asked += 1) > 2 ? 1 : 0}\n`;
      steps.push(args.slice(1).join(" "));
      return "";
    });
    const host = new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair: async (udid) => void steps.push(`repair ${udid}`) });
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
    const helper: ScreenHelper = {
      streamUrl: "screen",
      bodyUrl: "body",
      press: async () => undefined,
      scroll: async () => undefined,
      turn: async () => undefined,
      startRecording: async () => undefined,
      frozen: async () => false,
      stopRecording: async () => 0,
      touch: async () => undefined,
      shape: async () => ({ rotation: 0, width: 1, height: 1 }),
      fold: async () => undefined,
      stop: () => undefined,
      exited: new Promise(() => undefined),
    };
    const launch = async () => {
      order.push("launch");
      return helper;
    };
    const host = new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch, repair: async () => void order.push("repair") });
    const boots = [host.boot(OFF), host.boot(OFF)];
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([...boots, host.view(OFF)]);
    expect(order).toEqual(["boot", "bootstatus", "repair", "launch"]);
  });

  it("boots again one that went off in the middle of booting, once it is all the way off", async () => {
    const phone = { state: "Shutdown", boots: 0 };
    const given: AbortSignal[] = [];
    const execFile: ExecFileFn = async (file, args, options) => {
      const answer = (stdout: string) => ({ stdout, stderr: "" });
      if (file === "pgrep") throw new Error("exit 1");
      if (args.includes("list")) return answer(listing(phone.state));
      if (args.includes("boot")) {
        if (phone.state !== "Shutdown") throw new Error(`Unable to boot device in current state: ${phone.state}`);
        phone.state = "Booted";
        phone.boots += 1;
      }
      if (args.includes("bootstatus") && phone.boots === 1) {
        if (options?.signal) given.push(options.signal);
        // simctl waits for a device that is off without an end.
        return new Promise<never>(() => undefined);
      }
      return answer("");
    };
    const booted = vi.fn();
    void new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair: vi.fn() }).boot(OFF).then(booted);
    await vi.advanceTimersByTimeAsync(0);
    phone.state = "Shutting Down";
    await vi.advanceTimersByTimeAsync(3000);
    phone.state = "Shutdown";
    await vi.advanceTimersByTimeAsync(3000);
    expect(phone).toEqual({ state: "Booted", boots: 2 });
    expect(booted).toHaveBeenCalled();
    expect(given[0]?.aborted).toBe(true);
  });

  it("says so when it goes off each time it is booted", async () => {
    const execFile: ExecFileFn = async (_file, args) => {
      if (args.includes("list")) return { stdout: listing("Shutdown"), stderr: "" };
      return args.includes("bootstatus") ? new Promise<never>(() => undefined) : { stdout: "", stderr: "" };
    };
    const failed = vi.fn();
    void new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair: vi.fn() }).boot(OFF).catch(failed);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(failed).toHaveBeenCalledWith(new Error("켜는 동안 시뮬레이터가 자꾸 꺼져요"));
  });

  it("does not wait for Device Hub to take touch while Device Hub is closed", async () => {
    const phone = { state: "Shutdown" };
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return new Error("exit 1");
      if (args.includes("list")) return listing(phone.state);
      if (args.includes("boot")) phone.state = "Booted";
      return "com.apple.coredevice.dtuhidd.active 0\n";
    });
    const repair = vi.fn();
    // Resolves with the timers never moved.
    await new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair }).boot(OFF);
    expect(repair).not.toHaveBeenCalled();
  });

  it("tries again when a busy Mac is too slow to give touch back, and boots even if it never does", async () => {
    const phone = { state: "Shutdown" };
    const execFile = fakeExecFile(({ file, args }) => {
      if (file === "pgrep") return "1\n";
      if (args.includes("list")) return listing(phone.state);
      if (args.includes("boot")) phone.state = "Booted";
      return "com.apple.coredevice.dtuhidd.active 1\n";
    });
    const repair = vi.fn(async () => {});
    repair.mockRejectedValueOnce(new Error("timed out"));
    const host = new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair });
    await host.boot(OFF);
    expect(repair).toHaveBeenCalledTimes(2);
    repair.mockRejectedValue(new Error("timed out"));
    phone.state = "Shutdown";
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
    const host = new SimulatorHost({ keptOff: NONE_OFF, execFile, drawBezel: vi.fn(), takeScenes: vi.fn(), launch: vi.fn(), repair: vi.fn() });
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
