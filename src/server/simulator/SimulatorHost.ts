import path from "node:path";
import { z } from "zod";
import type { ScreenRotation } from "@/common/simulator/rotation";
import type { Simulator, SimulatorTouch } from "@/common/simulator/types";
import type { ExecFileFn } from "@/server/shared/ports";

/** A running screen helper for one simulator. */
export interface ScreenHelper {
  streamUrl: string;
  touch: (touches: readonly SimulatorTouch[]) => Promise<void>;
  /** How far to turn the streamed picture for the app to stand upright. */
  rotation: () => Promise<ScreenRotation>;
  stop: () => void;
  /** Settles when the helper process is gone, stopped or crashed. */
  exited: Promise<void>;
}

export interface SimulatorHostOptions {
  execFile: ExecFileFn;
  launch: (udid: string) => Promise<ScreenHelper>;
  repair: (udid: string) => Promise<void>;
  /** How long a helper outlives its last viewer, so a reload does not restart it. */
  idleMs?: number;
}

export interface ScreenView {
  streamUrl: string;
  close: () => void;
}

const IDLE_MS = 10_000;
/** Device Hub sets this inside the simulator when it takes touch input over. */
const TOUCH_TAKEN_KEY = "com.apple.coredevice.dtuhidd.active";

const deviceListSchema = z.object({
  devices: z.record(z.string(), z.array(z.object({ udid: z.string(), name: z.string(), state: z.string() }))),
});

interface OpenScreen {
  helper: Promise<ScreenHelper>;
  viewers: number;
  idle: ReturnType<typeof setTimeout> | null;
}

/** Keeps one screen helper per simulator, alive only while someone looks at it. */
export class SimulatorHost {
  private readonly screens = new Map<string, OpenScreen>();

  constructor(private readonly options: SimulatorHostOptions) {}

  async list(): Promise<Simulator[]> {
    const booted = await this.booted();
    return Promise.all(booted.map(async ({ udid, name }) => ({ udid, name, touchBlocked: await this.touchBlocked(udid) })));
  }

  async view(udid: string): Promise<ScreenView> {
    if (!this.screens.has(udid) && !(await this.booted()).some((device) => device.udid === udid)) {
      throw new Error("켜져 있지 않은 시뮬레이터예요");
    }
    const screen = this.screens.get(udid) ?? this.open(udid);
    if (screen.idle) clearTimeout(screen.idle);
    screen.idle = null;
    screen.viewers += 1;
    const { streamUrl } = await screen.helper;
    const closed = new AbortController();
    return {
      streamUrl,
      close: () => {
        if (closed.signal.aborted) return;
        closed.abort();
        screen.viewers -= 1;
        if (screen.viewers === 0) screen.idle = setTimeout(() => this.stop(udid, screen), this.options.idleMs ?? IDLE_MS);
      },
    };
  }

  async touch(udid: string, touches: readonly SimulatorTouch[]): Promise<void> {
    const screen = this.screens.get(udid);
    if (!screen) throw new Error("화면이 열려 있지 않아요");
    await (await screen.helper).touch(touches);
  }

  async rotation(udid: string): Promise<ScreenRotation> {
    const screen = this.screens.get(udid);
    return screen ? (await screen.helper).rotation() : 0;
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

  private open(udid: string): OpenScreen {
    const screen: OpenScreen = { helper: this.options.launch(udid), viewers: 0, idle: null };
    this.screens.set(udid, screen);
    const forget = () => {
      if (this.screens.get(udid) === screen) this.screens.delete(udid);
    };
    screen.helper.then((helper) => helper.exited).then(forget, forget);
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

  private async booted() {
    const { stdout } = await this.options.execFile("xcrun", ["simctl", "list", "devices", "booted", "--json"], { timeout: 10_000 });
    const { devices } = deviceListSchema.parse(JSON.parse(stdout));
    return Object.entries(devices).flatMap(([runtime, list]) => (runtime.includes(".iOS-") ? list.filter((device) => device.state === "Booted") : []));
  }

  private async touchBlocked(udid: string): Promise<boolean> {
    try {
      const { stdout } = await this.options.execFile("xcrun", ["simctl", "spawn", udid, "notifyutil", "-g", TOUCH_TAKEN_KEY], { timeout: 5000 });
      return stdout.trim() === `${TOUCH_TAKEN_KEY} 1`;
    } catch (error) {
      // A simulator that is starting or busy may not answer; a refused touch still tells, and the next poll asks again.
      console.warn("[simulator] touch state unknown", udid, error instanceof Error ? error.message : error);
      return false;
    }
  }
}
