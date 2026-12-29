import type { ScrcpyPacket } from "@/common/simulator/scrcpyStream";
import { androidId, type PanelSize, type ScreenShape, type Simulator, type SimulatorPress, type SimulatorScroll, type SimulatorTouch } from "@/common/simulator/types";
import type { JsonFile } from "@/server/shared/JsonFile";
import type { AndroidDevice } from "./AndroidDevices";
import { pasteMessage, pressMessage, RESET_VIDEO, scrollMessage, touchMessage, WAKE_UP } from "./scrcpyProtocol";
import { createVideoFeed, type VideoFeed } from "./videoFeed";

/** A running scrcpy server on one emulator. */
export interface AndroidLink {
  onPacket: (take: (packet: ScrcpyPacket) => void) => void;
  write: (message: Uint8Array) => void;
  density: number;
  /** Null on one that does not fold. */
  fold: { hinge: number; panels: { inner: PanelSize; cover: PanelSize } } | null;
  stop: () => void;
  exited: Promise<void>;
}

/** How far the app inside turned, and the size of the panel in use as built in. */
export interface AndroidPose {
  turned: 0 | 90 | 180 | 270;
  panel: PanelSize;
}

/** What only an emulator can do, by its serial. */
export interface AndroidControls {
  hinge: (serial: string) => Promise<number>;
  setHinge: (serial: string, degrees: number) => Promise<void>;
  pose: (serial: string) => Promise<AndroidPose>;
  /** Turns the device itself a quarter clockwise, as a hand does; the app inside follows when it can. */
  turn: (serial: string) => Promise<void>;
  /** Starts it without a window. `exited` settles when it went away again. */
  start: (avd: string) => { exited: Promise<void> };
  kill: (serial: string) => Promise<void>;
  /** Ends the emulator from outside, when it takes no commands. */
  end: (avd: string, force: boolean) => Promise<void>;
}

export interface AndroidRecorder {
  push: (packet: ScrcpyPacket) => void;
  /** Writes the movie and tells its length in seconds. */
  finish: (file: string) => Promise<number>;
  discard: () => Promise<void>;
}

export interface AndroidHostOptions {
  list: () => Promise<AndroidDevice[]>;
  launch: (serial: string) => Promise<AndroidLink>;
  controls: AndroidControls;
  record: () => Promise<AndroidRecorder>;
  keptOff: Pick<JsonFile<string[]>, "read" | "update">;
  idleMs?: number;
  firstPictureMs?: number;
  shutDownMs?: number;
  wait?: (ms: number) => Promise<void>;
}

interface Recording {
  since: number;
  recorder: AndroidRecorder;
  release: () => void;
  onKey: (() => void) | null;
}

interface Screen {
  serial: string;
  link: AndroidLink;
  feed: VideoFeed;
  /** The picture's size, told together with how far the app inside turned. */
  shown: { width: number; height: number; turned: 0 | 90 | 180 | 270 };
  /** The size the next touch is for; scrcpy takes no other. */
  size: PanelSize;
  /** Where it is, or where the fold under way ends. */
  hinge: number | null;
  /** The angle last set or read. */
  hingeNow: number;
  /** Infinity while it folds from here: what is read then is only passed through. */
  hingeReadAt: number;
  turnReadAt: number;
  /** Counts the folds, so a newer one ends an older one. */
  folds: number;
  recording: Recording | null;
  /** From the press on, so a second one does not start another. */
  startsRecording: boolean;
}

interface OpenScreen {
  screen: Promise<Screen>;
  holders: number;
  idle: ReturnType<typeof setTimeout> | null;
}

const IDLE_MS = 10_000;
const BOOT_MS = 180_000;
/** It saves its state on the way, so force waits this long. */
const SHUTDOWN_MS = 60_000;
const FORCED_MS = 10_000;
const WATCH_MS = 1000;
const POSE_READ_MS = 1000;
const POSE_RETRY_MS = 100;
const POSE_TRIES = 15;
/** A fold takes as long as the card's own movement: src/client/entities/simulator/model/androidBody.ts. */
const FOLD_STEPS = 14;
const FOLD_STEP_MS = 50;
/** For the last whole picture of a recording. */
const LAST_PICTURE_MS = 1500;
const FIRST_PICTURE_MS = 15_000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Slow at both ends, like a hand. */
const eased = (share: number) => (1 - Math.cos(Math.PI * share)) / 2;

/** Encoders round a picture's size down to a multiple of 8. */
const near = (picture: number, panel: number) => Math.abs(picture - panel) < 8;
/** Whether the picture is of the device in this pose, not of one it is still leaving. */
function fits({ turned, panel }: AndroidPose, { width, height }: PanelSize): boolean {
  const upright = turned === 0 || turned === 180;
  return upright ? near(width, panel.width) && near(height, panel.height) : near(width, panel.height) && near(height, panel.width);
}

/** Keeps one scrcpy per Android emulator, alive only while someone looks at it or records it. */
export class AndroidHost {
  private readonly screens = new Map<string, OpenScreen>();
  private readonly booting = new Map<string, Promise<void>>();
  private readonly turningOff = new Set<string>();

  constructor(private readonly options: AndroidHostOptions) {}

  async list(): Promise<Simulator[]> {
    // Read first: one marked after the devices were read would seem to have been turned on again.
    const marked = await this.options.keptOff.read();
    const devices = (await this.options.list()).map((device) => ({ ...device, id: androidId(device.avd) }));
    const backOn = devices.filter(({ id, serial }) => serial && marked.includes(id) && !this.turningOff.has(id)).map(({ id }) => id);
    if (backOn.length > 0) await this.unmark(backOn);
    return devices.map(({ id, name, os, serial, starting }) => ({
      udid: id,
      name,
      os,
      booted: serial !== null && !this.booting.has(id),
      touchBlocked: false,
      keptOff: marked.includes(id) && !backOn.includes(id),
      ...(starting || (serial && this.booting.has(id)) ? { busy: true as const } : {}),
      ...(serial ? { serial } : {}),
    }));
  }

  boot(id: string): Promise<void> {
    const running = this.booting.get(id);
    if (running) return running;
    const started = this.unmark([id])
      .then(() => this.start(id))
      .finally(() => this.booting.delete(id));
    this.booting.set(id, started);
    return started;
  }

  /** Turns it off with every app in it, by force when it does not go by itself, and keeps it off until someone turns it on. */
  async shutDown(id: string): Promise<void> {
    this.turningOff.add(id);
    try {
      // Marked first, or a card that sees it go off would boot it again.
      await this.options.keptOff.update((ids) => [...new Set([...ids, id])]);
      const { avd, serial, starting } = await this.deviceOf(id);
      if (!serial && !starting) return;
      const { controls, shutDownMs = SHUTDOWN_MS } = this.options;
      const isOff = async () => {
        const device = await this.deviceOf(id);
        return !device.serial && !device.starting;
      };
      await (serial ? controls.kill(serial) : controls.end(avd, false)).catch((error: unknown) => console.warn("[android] did not take the order to turn off", avd, error));
      if (await this.until(isOff, shutDownMs)) return;
      console.warn("[android] does not go off, ending it by force", avd);
      await controls.end(avd, true);
      if (!(await this.until(isOff, FORCED_MS))) throw new Error("에뮬레이터를 끄지 못했어요");
    } catch (error) {
      await this.unmark([id]);
      throw error;
    } finally {
      this.turningOff.delete(id);
    }
  }

  async stream(id: string): Promise<ReadableStream<Uint8Array>> {
    const { screen, release } = await this.hold(id);
    const reader = screen.feed.open().getReader();
    void reader.closed.then(release, release);
    return new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        },
        cancel: (reason) => reader.cancel(reason),
      },
      { highWaterMark: 0 },
    );
  }

  async shape(id: string): Promise<ScreenShape> {
    const { screen, release } = await this.hold(id);
    try {
      if (screen.hinge !== null && Date.now() - screen.hingeReadAt > POSE_READ_MS) void this.readHinge(screen);
      if (Date.now() - screen.turnReadAt > POSE_READ_MS) void this.readTurn(screen);
      return {
        rotation: 0,
        ...screen.shown,
        ...(screen.hinge !== null && screen.link.fold ? { hinge: screen.hinge, panels: screen.link.fold.panels } : {}),
        ...(screen.recording ? { recordingSince: screen.recording.since } : {}),
      };
    } finally {
      release();
    }
  }

  async touch(id: string, touches: readonly SimulatorTouch[]): Promise<void> {
    const { link, size } = await this.shown(id);
    touches.forEach((touch) => link.write(touchMessage(touch, size)));
  }

  async scroll(id: string, scroll: SimulatorScroll): Promise<void> {
    const { link, size } = await this.shown(id);
    link.write(scrollMessage(scroll, size, link.density));
  }

  async press(id: string, press: SimulatorPress): Promise<void> {
    (await this.shown(id)).link.write(pressMessage(press));
  }

  async paste(id: string, text: string): Promise<void> {
    (await this.shown(id)).link.write(pasteMessage(text));
  }

  async serialOf(id: string): Promise<string> {
    const { serial } = await this.deviceOf(id);
    if (!serial) throw new Error("켜져 있지 않은 에뮬레이터예요");
    return serial;
  }

  async turn(id: string): Promise<void> {
    await this.options.controls.turn((await this.shown(id)).serial);
  }

  async fold(id: string, degrees: number): Promise<void> {
    const screen = await this.shown(id);
    if (screen.hinge === null) throw new Error("접을 수 없는 에뮬레이터예요");
    const from = screen.hingeNow;
    const { controls, wait = pause } = this.options;
    const turn = (screen.folds += 1);
    // Told at once, so the card moves together with the hinge.
    screen.hinge = degrees;
    screen.hingeReadAt = Infinity;
    const step = async (index: number): Promise<void> => {
      if (screen.folds !== turn) return;
      screen.hingeNow = Math.round(from + (degrees - from) * eased(index / FOLD_STEPS));
      await Promise.all([controls.setHinge(screen.serial, screen.hingeNow), wait(FOLD_STEP_MS)]);
      if (index < FOLD_STEPS) await step(index + 1);
    };
    try {
      await step(1);
    } finally {
      if (screen.folds === turn) screen.hingeReadAt = Date.now();
    }
    // Closing it can put it to sleep; the outer panel is what a person wants to see then.
    if (screen.folds === turn && degrees < from) screen.link.write(WAKE_UP);
  }

  /** Counts as looking until it is stopped, so leaving the canvas does not cut it. */
  async startRecording(id: string): Promise<void> {
    const { screen, release } = await this.hold(id);
    if (screen.recording || screen.startsRecording) {
      release();
      throw new Error("이미 녹화하고 있어요");
    }
    screen.startsRecording = true;
    try {
      screen.recording = { since: Date.now(), recorder: await this.options.record(), release, onKey: null };
      screen.link.write(RESET_VIDEO);
    } catch (error) {
      release();
      throw error;
    } finally {
      screen.startsRecording = false;
    }
  }

  async stopRecording(id: string, file: string): Promise<number> {
    const screen = await this.shown(id);
    const { recording } = screen;
    if (!recording) throw new Error("녹화하고 있지 않아요");
    try {
      // A still screen sends nothing, so the movie would end at its last change.
      const last = new Promise<void>((resolve) => {
        recording.onKey = resolve;
      });
      screen.link.write(RESET_VIDEO);
      await Promise.race([last, pause(LAST_PICTURE_MS)]);
      screen.recording = null;
      return await recording.recorder.finish(file);
    } finally {
      // Another one may have started while this one was saved.
      if (screen.recording === recording) screen.recording = null;
      recording.release();
    }
  }

  private async start(id: string): Promise<void> {
    // A second copy of one that Android Studio is starting would end at once.
    await this.until(async () => !(await this.deviceOf(id)).starting, BOOT_MS);
    const device = await this.deviceOf(id);
    if (device.serial) return;
    // Turned off here while this waited.
    if ((await this.options.keptOff.read()).includes(id)) throw new Error("켜는 동안 껐어요");
    const gone = { yes: false };
    void this.options.controls.start(device.avd).exited.then(() => {
      gone.yes = true;
    });
    const on = await this.until(async () => gone.yes || (await this.deviceOf(id)).serial !== null, BOOT_MS);
    if (!on || gone.yes) throw new Error("에뮬레이터를 켜지 못했어요");
  }

  private async until(done: () => Promise<boolean>, ms: number): Promise<boolean> {
    const deadline = Date.now() + ms;
    const look = async (): Promise<boolean> => {
      if (await done()) return true;
      if (Date.now() > deadline) return false;
      await (this.options.wait ?? pause)(WATCH_MS);
      return look();
    };
    return look();
  }

  private async unmark(ids: readonly string[]): Promise<void> {
    if (!(await this.options.keptOff.read()).some((id) => ids.includes(id))) return;
    await this.options.keptOff.update((marked) => marked.filter((id) => !ids.includes(id)));
  }

  private async deviceOf(id: string): Promise<AndroidDevice> {
    const device = (await this.options.list()).find(({ avd }) => androidId(avd) === id);
    if (!device) throw new Error("이 맥에 없는 에뮬레이터예요");
    return device;
  }

  private async readHinge(screen: Screen): Promise<void> {
    screen.hingeReadAt = Date.now();
    const { folds } = screen;
    try {
      const hinge = await this.options.controls.hinge(screen.serial);
      // While it folds from here, the end of that fold is already told.
      if (screen.folds !== folds) return;
      screen.hinge = hinge;
      screen.hingeNow = hinge;
    } catch (error) {
      console.warn("[android] hinge not read", screen.serial, error instanceof Error ? error.message : error);
    }
  }

  /** The turn that belongs to a new picture's size: the picture comes before the device is done turning. Null when it is not told. */
  private async settledTurn(serial: string, size: PanelSize, passed: () => boolean, tries = POSE_TRIES): Promise<AndroidPose["turned"] | null> {
    const pose = await this.options.controls.pose(serial).catch((error: unknown) => {
      console.warn("[android] pose not read", serial, error instanceof Error ? error.message : error);
      return null;
    });
    if (pose && fits(pose, size)) return pose.turned;
    if (tries <= 1 || passed()) return null;
    await (this.options.wait ?? pause)(POSE_RETRY_MS);
    return this.settledTurn(serial, size, passed, tries - 1);
  }

  /** A half turn leaves the picture's size as it was, so no session tells of it. */
  private async readTurn(screen: Screen): Promise<void> {
    screen.turnReadAt = Date.now();
    const { size } = screen;
    try {
      const pose = await this.options.controls.pose(screen.serial);
      if (screen.size === size && fits(pose, size)) screen.shown = { ...size, turned: pose.turned };
    } catch (error) {
      console.warn("[android] turn not read", screen.serial, error instanceof Error ? error.message : error);
    }
  }

  private shown(id: string): Promise<Screen> {
    return this.screens.get(id)?.screen ?? Promise.reject(new Error("화면이 열려 있지 않아요"));
  }

  /** Keeps the screen open until it is released. */
  private async hold(id: string): Promise<{ screen: Screen; release: () => void }> {
    await this.booting.get(id);
    const open = this.screens.get(id) ?? this.open(id);
    if (open.idle) clearTimeout(open.idle);
    open.idle = null;
    open.holders += 1;
    const held = { yes: true };
    const release = () => {
      if (!held.yes) return;
      held.yes = false;
      open.holders -= 1;
      if (open.holders === 0) open.idle = setTimeout(() => this.close(id, open), this.options.idleMs ?? IDLE_MS);
    };
    try {
      return { screen: await open.screen, release };
    } catch (error) {
      release();
      throw error;
    }
  }

  private open(id: string): OpenScreen {
    const open: OpenScreen = { screen: this.connect(id), holders: 0, idle: null };
    this.screens.set(id, open);
    const forget = () => {
      if (open.idle) clearTimeout(open.idle);
      if (this.screens.get(id) === open) this.screens.delete(id);
    };
    open.screen.then(({ link }) => link.exited).then(forget, forget);
    return open;
  }

  private close(id: string, open: OpenScreen): void {
    if (this.screens.get(id) === open) this.screens.delete(id);
    open.screen.then(
      ({ link }) => link.stop(),
      () => undefined,
    );
  }

  /** Settles with the first picture's size. */
  private async connect(id: string): Promise<Screen> {
    const { serial } = await this.deviceOf(id);
    if (!serial) throw new Error("켜져 있지 않은 에뮬레이터예요");
    const link = await this.options.launch(serial);
    const feed = createVideoFeed({ reset: () => link.write(RESET_VIDEO) });
    const { promise, resolve, reject } = Promise.withResolvers<Screen>();
    const state: { screen: Screen | null; sessions: number } = { screen: null, sessions: 0 };

    const resized = async (size: PanelSize) => {
      if (state.screen) state.screen.size = size;
      const session = (state.sessions += 1);
      const turned = await this.settledTurn(serial, size, () => session !== state.sessions);
      if (session !== state.sessions) return;
      if (state.screen) state.screen.shown = { ...size, turned: turned ?? state.screen.shown.turned };
      else {
        state.screen = { serial, link, feed, shown: { ...size, turned: turned ?? 0 }, size, hinge: link.fold?.hinge ?? null, hingeNow: link.fold?.hinge ?? 0, hingeReadAt: Date.now(), turnReadAt: Date.now(), folds: 0, recording: null, startsRecording: false };
        resolve(state.screen);
      }
    };

    link.onPacket((packet) => {
      feed.push(packet);
      const recording = state.screen?.recording;
      recording?.recorder.push(packet);
      if (packet.kind === "key") recording?.onKey?.();
      if (packet.kind === "session") void resized({ width: packet.width, height: packet.height });
    });
    const first = setTimeout(() => {
      console.warn("[android] no picture came", serial);
      link.stop();
    }, this.options.firstPictureMs ?? FIRST_PICTURE_MS);
    void promise.then(
      () => clearTimeout(first),
      () => clearTimeout(first),
    );
    void link.exited.then(() => {
      feed.end();
      reject(new Error("에뮬레이터 화면을 켜지 못했어요"));
      const recording = state.screen?.recording;
      if (!recording) return;
      console.warn("[android] recording lost with its screen", serial);
      if (state.screen) state.screen.recording = null;
      recording.release();
      void recording.recorder.discard();
    });
    return promise;
  }
}
