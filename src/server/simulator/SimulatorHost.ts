import path from "node:path";
import { z } from "zod";
import type { ScreenShape, Simulator, SimulatorBezel, SimulatorPress, SimulatorScroll, SimulatorTouch } from "@/common/simulator/types";
import type { JsonFile } from "@/server/shared/JsonFile";
import type { ExecFileFn } from "@/server/shared/ports";

/** A running screen helper for one simulator. */
export interface ScreenHelper {
  streamUrl: string;
  /** The whole body in depth with its screen on it; only a foldable has one. */
  bodyUrl: string;
  touch: (touches: readonly SimulatorTouch[]) => Promise<void>;
  shape: () => Promise<ScreenShape>;
  fold: (degrees: number) => Promise<void>;
  press: (press: SimulatorPress) => Promise<void>;
  scroll: (scroll: SimulatorScroll) => Promise<void>;
  /** Turns the device a quarter clockwise. */
  turn: () => Promise<void>;
  startRecording: () => Promise<void>;
  /** No picture came from the simulator for a while, though one is due several times a second even of a still screen. */
  frozen: () => Promise<boolean>;
  /** Writes the recording into the file and tells its length in seconds. */
  stopRecording: (file: string) => Promise<number>;
  stop: () => void;
  /** Settles when the helper process is gone, stopped or crashed. */
  exited: Promise<void>;
}

interface Panel {
  width: number;
  height: number;
}

export interface SimulatorHostOptions {
  execFile: ExecFileFn;
  launch: (udid: string, device: { folds: boolean }) => Promise<ScreenHelper>;
  repair: (udid: string) => Promise<void>;
  drawBezel: (deviceType: string, panel: Panel) => Promise<SimulatorBezel | null>;
  /** The simulators a person turned off, kept past a restart. */
  keptOff: Pick<JsonFile<string[]>, "read" | "update">;
  takeScenes: (file: string, seconds: number) => Promise<{ path: string; at: number }[]>;
  /** How long a helper outlives its last viewer, so a reload does not restart it. */
  idleMs?: number;
}

export interface ScreenView {
  streamUrl: string;
  bodyUrl: string;
  close: () => void;
}

const IDLE_MS = 10_000;
/** How often a screen is looked at for whether its pictures still come. */
const FROZEN_WATCH_MS = 4000;
/** Device Hub sets this inside the simulator when it takes touch input over. */
export const TOUCH_TAKEN_KEY = "com.apple.coredevice.dtuhidd.active";

/** Device Hub takes touch over a few seconds after a boot, so a free one is asked again for this long. */
const TOUCH_TAKEN_TRIES = 12;
const TOUCH_TAKEN_POLL_MS = 500;
const TAKE_BACK_TRIES = 3;
/** A booting simulator loads the Mac so much that a command into it can take this long. */
const BOOT_ANSWER_MS = 60_000;

const deviceListSchema = z.object({
  devices: z.record(z.string(), z.array(z.object({ udid: z.string(), name: z.string(), state: z.string(), deviceTypeIdentifier: z.string().optional() }))),
});

const IOS_RUNTIME = /\.iOS-(\d+)-(\d+)/;

interface OpenScreen {
  helper: Promise<ScreenHelper>;
  viewers: number;
  idle: ReturnType<typeof setTimeout> | null;
}

const BOOT_TRIES = 3;
const BOOT_WATCH_MS = 1000;
const SHUTDOWN_WATCHES = 30;
const FORCED_WATCHES = 10;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Keeps one screen helper per simulator, alive only while someone looks at it. */
export class SimulatorHost {
  private readonly screens = new Map<string, OpenScreen>();
  private readonly bezels = new Map<string, Promise<SimulatorBezel | null>>();
  private readonly recordings = new Map<string, { since: number; close: () => void }>();
  private readonly booting = new Map<string, Promise<void>>();
  private readonly turningOff = new Set<string>();

  constructor(private readonly options: SimulatorHostOptions) {}

  async list(): Promise<Simulator[]> {
    // Read first: one marked after the devices were read would seem to have been turned on again.
    const marked = await this.options.keptOff.read();
    const devices = await this.devices();
    // Turned on elsewhere, such as from Xcode.
    const backOn = devices.filter(({ udid, state }) => state === "Booted" && marked.includes(udid) && !this.turningOff.has(udid)).map(({ udid }) => udid);
    if (backOn.length > 0) await this.unmark(backOn);
    const listed = await Promise.all(
      devices.map(async ({ udid, name, os, booted, state }) => ({
        udid,
        name,
        os,
        booted,
        touchBlocked: booted && (await this.touchBlocked(udid)),
        keptOff: marked.includes(udid) && !backOn.includes(udid),
        ...(!booted && state !== "Shutdown" ? { busy: true as const } : {}),
      })),
    );
    return listed.sort((a, b) => Number(b.booted) - Number(a.booted));
  }

  /**
   * Boots a simulator without a window. Device Hub takes its touch over even so, and taking it back closes the running
   * apps, so that happens here, before there are any.
   */
  boot(udid: string): Promise<void> {
    const running = this.booting.get(udid);
    if (running) return running;
    const started = this.unmark([udid]).then(() => this.start(udid)).finally(() => this.booting.delete(udid));
    this.booting.set(udid, started);
    return started;
  }

  /** Turns it off with every app in it, by force when it does not go by itself, and keeps it off until someone turns it on. */
  async shutDown(udid: string): Promise<void> {
    this.turningOff.add(udid);
    try {
      // Marked first, or a card that sees it go off would boot it again.
      await this.options.keptOff.update((udids) => [...new Set([...udids, udid])]);
      await this.options.execFile("xcrun", ["simctl", "shutdown", udid], { timeout: 60_000 }).catch((error: unknown) => {
        console.warn("[simulator] did not take the order to turn off", udid, error instanceof Error ? error.message : error);
      });
      if (await this.isOff(udid, SHUTDOWN_WATCHES)) return;
      console.warn("[simulator] does not go off, ending it by force", udid);
      // Everything in a simulator runs under this one process. pkill fails when nothing matches.
      await this.options.execFile("/usr/bin/pkill", ["-KILL", "-f", `^launchd_sim .*/${udid}/`], { timeout: 5000 }).catch(() => undefined);
      if (!(await this.isOff(udid, FORCED_WATCHES))) throw new Error("시뮬레이터를 끄지 못했어요");
    } catch (error) {
      await this.unmark([udid]);
      throw error;
    } finally {
      this.turningOff.delete(udid);
    }
  }

  private async isOff(udid: string, watches: number): Promise<boolean> {
    if ((await this.stateOf(udid)) === "Shutdown") return true;
    if (watches === 0) return false;
    await pause(BOOT_WATCH_MS);
    return this.isOff(udid, watches - 1);
  }

  private async unmark(udids: readonly string[]): Promise<void> {
    if (!(await this.options.keptOff.read()).some((udid) => udids.includes(udid))) return;
    await this.options.keptOff.update((marked) => marked.filter((udid) => !udids.includes(udid)));
  }

  /** Quitting the Simulator app and Device Hub one after the other turns it off a second time, while it boots again. */
  private async start(udid: string, tries = BOOT_TRIES): Promise<void> {
    const state = await this.stateOf(udid);
    if (state === "Booted") return;
    if (tries < BOOT_TRIES && (await this.options.keptOff.read()).includes(udid)) throw new Error("켜는 동안 껐어요");
    if (tries === 0) throw new Error("켜는 동안 시뮬레이터가 자꾸 꺼져요");
    if (state === "Shutting Down") await this.goesOff(udid, SHUTDOWN_WATCHES);
    await this.options.execFile("xcrun", ["simctl", "boot", udid], { timeout: 60_000 });
    if (await this.finishesBooting(udid)) await this.takeTouchBack(udid);
    return this.start(udid, tries - 1);
  }

  private async goesOff(udid: string, watches: number): Promise<void> {
    await pause(BOOT_WATCH_MS);
    if (watches > 1 && (await this.stateOf(udid)) === "Shutting Down") await this.goesOff(udid, watches - 1);
  }

  /** False when it went off instead; simctl would go on waiting for it. */
  private async finishesBooting(udid: string): Promise<boolean> {
    const waiting = new AbortController();
    const wentOff = async (): Promise<boolean> => {
      await pause(BOOT_WATCH_MS);
      if (waiting.signal.aborted) return false;
      return (await this.stateOf(udid)) === "Booted" ? wentOff() : true;
    };
    try {
      return await Promise.race([
        this.options.execFile("xcrun", ["simctl", "bootstatus", udid], { timeout: 180_000, signal: waiting.signal }).then(() => true),
        wentOff().then((off) => !off),
      ]);
    } finally {
      waiting.abort();
    }
  }

  private async stateOf(udid: string): Promise<string | undefined> {
    return (await this.devices()).find((device) => device.udid === udid)?.state;
  }

  private async takeTouchBack(udid: string): Promise<void> {
    // pgrep fails when nothing matches.
    const deviceHubOpen = await this.options.execFile("pgrep", ["-x", "DeviceHub"], { timeout: 5000 }).then(() => true, () => false);
    if (!deviceHubOpen) return;
    const taken = async (tries: number): Promise<boolean> => {
      if (await this.touchBlocked(udid, BOOT_ANSWER_MS)) return true;
      if (tries <= 1) return false;
      await pause(TOUCH_TAKEN_POLL_MS);
      return taken(tries - 1);
    };
    if (!(await taken(TOUCH_TAKEN_TRIES))) return;
    // Its commands time out on a busy Mac. The screen shows without touch too, with a button to take it back.
    const takeBack = async (tries: number): Promise<void> => {
      try {
        await this.options.repair(udid);
      } catch (error) {
        console.warn("[simulator] touch not taken back", udid, error instanceof Error ? error.message : error);
        if (tries > 1) await takeBack(tries - 1);
      }
    };
    await takeBack(TAKE_BACK_TRIES);
  }

  async view(udid: string): Promise<ScreenView> {
    await this.booting.get(udid);
    const shown = this.screens.get(udid);
    const device = shown ? null : (await this.devices()).find((entry) => entry.udid === udid && entry.booted);
    if (device === undefined) throw new Error("켜져 있지 않은 시뮬레이터예요");
    const screen = shown ?? this.screens.get(udid) ?? this.open(udid, device?.folds ?? false);
    if (screen.idle) clearTimeout(screen.idle);
    screen.idle = null;
    screen.viewers += 1;
    const { streamUrl, bodyUrl } = await screen.helper;
    const closed = new AbortController();
    return {
      streamUrl,
      bodyUrl,
      close: () => {
        if (closed.signal.aborted) return;
        closed.abort();
        screen.viewers -= 1;
        if (screen.viewers === 0) screen.idle = setTimeout(() => this.stop(udid, screen), this.options.idleMs ?? IDLE_MS);
      },
    };
  }

  async touch(udid: string, touches: readonly SimulatorTouch[]): Promise<void> {
    await (await this.shown(udid)).touch(touches);
  }

  /** Counts as looking: the desktop app paints the screen itself and asks only this, and touch needs the helper. */
  async shape(udid: string): Promise<ScreenShape> {
    const view = await this.view(udid);
    try {
      const shape = await (await this.shown(udid)).shape();
      const recording = this.recordings.get(udid);
      return recording ? { ...shape, recordingSince: recording.since } : shape;
    } finally {
      view.close();
    }
  }

  /** The body around a panel. It never changes, so it is drawn once. */
  async bezel(udid: string, panel: Panel): Promise<SimulatorBezel | null> {
    const deviceType = (await this.devices()).find((device) => device.udid === udid)?.deviceType;
    if (!deviceType) return null;
    const key = `${deviceType} ${panel.width}x${panel.height}`;
    const drawn = this.bezels.get(key) ?? this.options.drawBezel(deviceType, panel);
    this.bezels.set(key, drawn);
    drawn.catch(() => this.bezels.delete(key));
    return drawn;
  }

  async fold(udid: string, degrees: number): Promise<void> {
    await (await this.shown(udid)).fold(degrees);
  }

  async press(udid: string, press: SimulatorPress): Promise<void> {
    await (await this.shown(udid)).press(press);
  }

  async scroll(udid: string, scroll: SimulatorScroll): Promise<void> {
    await (await this.shown(udid)).scroll(scroll);
  }

  async turn(udid: string): Promise<void> {
    await (await this.shown(udid)).turn();
  }

  /** Counts as looking until it is stopped, so leaving the canvas does not cut it. */
  async startRecording(udid: string): Promise<void> {
    if (this.recordings.has(udid)) throw new Error("이미 녹화하고 있어요");
    const open = this.screens.get(udid);
    if (open) await this.replaceFrozen(udid, open);
    const view = await this.view(udid);
    const recording = { since: Date.now(), close: view.close };
    this.recordings.set(udid, recording);
    const forget = () => {
      view.close();
      if (this.recordings.get(udid) === recording) this.recordings.delete(udid);
    };
    try {
      const helper = await this.shown(udid);
      void helper.exited.then(forget);
      await helper.startRecording();
    } catch (error) {
      forget();
      throw error;
    }
  }

  async stopRecording(udid: string, file: string): Promise<number> {
    const recording = this.recordings.get(udid);
    if (!recording) throw new Error("녹화하고 있지 않아요");
    this.recordings.delete(udid);
    try {
      return await (await this.shown(udid)).stopRecording(file);
    } finally {
      recording.close();
    }
  }

  /** Pictures out of a recording, for a session that cannot watch it. */
  scenes(file: string, seconds: number): Promise<{ path: string; at: number }[]> {
    return this.options.takeScenes(file, seconds);
  }

  /** Closes every app running in the simulator, so it runs only when a person asks. The helper must reconnect after it. */
  async repairTouch(udid: string): Promise<void> {
    const screen = this.screens.get(udid);
    if (screen) this.stop(udid, screen);
    await this.options.repair(udid);
  }

  /** Opens the Device Hub of the selected Xcode, where a simulator takes keyboard input. */
  async openDeviceHub(): Promise<void> {
    const { stdout } = await this.options.execFile("xcode-select", ["-p"], { timeout: 5000 });
    await this.options.execFile("open", ["-a", path.join(stdout.trim(), "..", "Applications", "DeviceHub.app")], { timeout: 10_000 });
  }

  stopAll(): void {
    [...this.screens].forEach(([udid, screen]) => this.stop(udid, screen));
  }

  /** The helper can lose the simulator's screen for good and then goes on with its last picture; a new one finds it again. */
  private async replaceFrozen(udid: string, screen: OpenScreen): Promise<void> {
    const frozen = await screen.helper.then((helper) => helper.frozen()).catch(() => false);
    if (!frozen || this.screens.get(udid) !== screen) return;
    console.warn("[simulator] no picture comes any more, starting the screen anew", udid);
    this.stop(udid, screen);
  }

  private async watchFrozen(udid: string, screen: OpenScreen): Promise<void> {
    await pause(FROZEN_WATCH_MS);
    if (this.screens.get(udid) !== screen) return;
    // What it recorded so far would go with the helper.
    if (!this.recordings.has(udid)) await this.replaceFrozen(udid, screen);
    return this.watchFrozen(udid, screen);
  }

  private shown(udid: string): Promise<ScreenHelper> {
    const screen = this.screens.get(udid);
    return screen ? screen.helper : Promise.reject(new Error("화면이 열려 있지 않아요"));
  }

  private open(udid: string, folds: boolean): OpenScreen {
    const screen: OpenScreen = { helper: this.options.launch(udid, { folds }), viewers: 0, idle: null };
    this.screens.set(udid, screen);
    const forget = () => {
      if (this.screens.get(udid) === screen) this.screens.delete(udid);
    };
    screen.helper.then((helper) => helper.exited).then(forget, forget);
    void screen.helper.then(() => this.watchFrozen(udid, screen), () => undefined);
    return screen;
  }

  private stop(udid: string, screen: OpenScreen): void {
    if (screen.idle) clearTimeout(screen.idle);
    if (this.screens.get(udid) === screen) this.screens.delete(udid);
    screen.helper.then(
      (helper) => helper.stop(),
      () => undefined,
    );
  }

  private async devices() {
    const { stdout } = await this.options.execFile("xcrun", ["simctl", "list", "devices", "available", "--json"], { timeout: 10_000 });
    const { devices } = deviceListSchema.parse(JSON.parse(stdout));
    return Object.entries(devices).flatMap(([runtime, list]) => {
      const version = IOS_RUNTIME.exec(runtime);
      if (!version) return [];
      return list.map(({ udid, name, state, deviceTypeIdentifier }) => ({
        udid,
        name,
        state,
        os: `iOS ${version[1]}.${version[2]}`,
        // One still booting is not ready to be shown, though simctl already calls it booted.
        booted: state === "Booted" && !this.booting.has(udid),
        deviceType: deviceTypeIdentifier,
        folds: deviceTypeIdentifier?.endsWith(".iPhone-Duo") ?? false,
      }));
    });
  }

  private async touchBlocked(udid: string, timeout = 5000): Promise<boolean> {
    try {
      const { stdout } = await this.options.execFile("xcrun", ["simctl", "spawn", udid, "notifyutil", "-g", TOUCH_TAKEN_KEY], { timeout });
      return stdout.trim() === `${TOUCH_TAKEN_KEY} 1`;
    } catch (error) {
      // A simulator that is starting or busy may not answer; a refused touch still tells, and the next poll asks again.
      console.warn("[simulator] touch state unknown", udid, error instanceof Error ? error.message : error);
      return false;
    }
  }
}
