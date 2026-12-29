import { describe, expect, it, type Mock, vi } from "vitest";
import type { ScrcpyPacket } from "@/common/simulator/scrcpyStream";
import type { AndroidDevice } from "./AndroidDevices";
import { AndroidHost, type AndroidLink } from "./AndroidHost";
import { pressMessage, RESET_VIDEO, touchMessage } from "./scrcpyProtocol";

const FOLD = "android:Galaxy_Fold";
const inner = { width: 2448, height: 1848 };
const cover = { width: 1248, height: 1972 };
const session = (size: { width: number; height: number }): ScrcpyPacket => ({ kind: "session", ...size, bytes: Uint8Array.of(1) });

function setup({ on = true, folds = true, keptOff = [] as string[] } = {}) {
  const state = { device: { avd: "Galaxy_Fold", name: "Galaxy Fold", os: "Android 16", serial: on ? "emulator-5554" : null } as AndroidDevice, keptOff, pose: { turned: 0 as 0 | 90 | 180, panel: inner as { width: number; height: number } }, diesAtStart: false, silent: false, deaf: false, stuck: false };
  const ends: boolean[] = [];
  const links: { serial: string; written: Uint8Array[]; push: (packet: ScrcpyPacket) => void; stop: Mock<() => void> }[] = [];
  const hinges: number[] = [];
  const recorder = { push: vi.fn(), finish: vi.fn(async () => 3.5), discard: vi.fn(async () => undefined) };
  const launch = vi.fn(async (serial: string): Promise<AndroidLink> => {
    const exited = Promise.withResolvers<void>();
    const takers: ((packet: ScrcpyPacket) => void)[] = [];
    const link = { serial, written: [] as Uint8Array[], push: (packet: ScrcpyPacket) => takers.forEach((take) => take(packet)), stop: vi.fn(() => exited.resolve()) };
    links.push(link);
    if (!state.silent) queueMicrotask(() => setTimeout(() => link.push(session(inner)), 0));
    return { onPacket: (take) => void takers.push(take), write: (message) => void link.written.push(message), density: 420, fold: folds ? { hinge: 180, panels: { inner, cover } } : null, stop: link.stop, exited: exited.promise };
  });
  const start = vi.fn(() => {
    if (state.diesAtStart) return { exited: Promise.resolve() };
    state.device = { ...state.device, serial: "emulator-5560" };
    return { exited: new Promise<void>(() => undefined) };
  });
  const host = new AndroidHost({
    list: async () => [state.device],
    launch,
    controls: {
      hinge: async () => hinges.at(-1) ?? 180,
      setHinge: async (_serial, degrees) => void hinges.push(degrees),
      pose: async () => state.pose,
      turn: async () => void (state.pose = { ...state.pose, turned: 90 }),
      start,
      kill: async () => {
        if (state.deaf) throw new Error("timed out");
        state.device = { ...state.device, serial: null };
      },
      end: async (_avd, force) => {
        ends.push(force);
        if (force || !state.stuck) state.device = { ...state.device, serial: null, starting: false };
      },
    },
    record: async () => recorder,
    keptOff: { read: async () => state.keptOff, update: async (work) => (state.keptOff = work(state.keptOff)) },
    idleMs: 10,
    firstPictureMs: 50,
    shutDownMs: 20,
    wait: () => new Promise((resolve) => setTimeout(resolve, 0)),
  });
  return { host, state, links, launch, hinges, start, recorder, ends };
}

const same = (a: Uint8Array | undefined, b: Uint8Array) => expect([...(a ?? [])]).toEqual([...b]);

describe("AndroidHost", () => {
  it("runs one scrcpy for any number of viewers and stops it after the last one left", async () => {
    const { host, links, launch } = setup();
    const first = await host.stream(FOLD);
    const second = await host.stream(FOLD);
    expect(launch).toHaveBeenCalledTimes(1);
    await first.cancel();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(links[0]?.stop).not.toHaveBeenCalled();
    await second.cancel();
    await vi.waitFor(() => expect(links[0]?.stop).toHaveBeenCalled());
  });

  it("starts scrcpy anew after it ended on its own, and ends the pictures of the old one", async () => {
    const { host, links, launch } = setup();
    const reader = (await host.stream(FOLD)).getReader();
    links[0]?.stop();
    const drained = async (): Promise<void> => ((await reader.read()).done ? undefined : drained());
    await drained();
    await (await host.stream(FOLD)).cancel();
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it("places a touch on the panel that shows now", async () => {
    const { host, links, state } = setup();
    await host.stream(FOLD);
    await host.shape(FOLD);
    state.pose = { turned: 0, panel: cover };
    links[0]?.push(session(cover));
    await host.touch(FOLD, [{ type: "begin", x: 0.5, y: 0.5 }]);
    same(links[0]?.written.at(-1), touchMessage({ type: "begin", x: 0.5, y: 0.5 }, cover));
    await host.press(FOLD, { key: "back" });
    same(links[0]?.written.at(-1), pressMessage({ key: "back" }));
  });

  it("tells the shape, and how far the app inside turned once it did", async () => {
    const { host, links } = setup();
    await host.stream(FOLD);
    expect(await host.shape(FOLD)).toEqual({ rotation: 0, ...inner, turned: 0, hinge: 180, panels: { inner, cover } });
    await host.turn(FOLD);
    links[0]?.push(session({ width: 1848, height: 2448 }));
    await vi.waitFor(async () => expect(await host.shape(FOLD)).toMatchObject({ width: 1848, height: 2448, turned: 90 }));
  });

  it("does not pair the new picture with the turn the device is still leaving", async () => {
    const { host, links, state } = setup();
    await host.stream(FOLD);
    await host.shape(FOLD);
    state.pose = { ...state.pose, turned: 180 };
    links[0]?.push(session({ width: 1848, height: 2448 }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await host.shape(FOLD)).toMatchObject({ ...inner, turned: 0 });
    state.pose = { ...state.pose, turned: 90 };
    await vi.waitFor(async () => expect(await host.shape(FOLD)).toMatchObject({ width: 1848, height: 2448, turned: 90 }));
  });

  it("folds step by step like a hand, and ends exactly where it was asked to", async () => {
    const { host, hinges } = setup();
    await host.stream(FOLD);
    await host.fold(FOLD, 0);
    expect(hinges.length).toBeGreaterThan(5);
    expect(hinges).toEqual(hinges.toSorted((a, b) => b - a));
    expect(hinges.at(-1)).toBe(0);
    expect((await host.shape(FOLD)).hinge).toBe(0);
  });

  it("gives way to a fold asked for meanwhile", async () => {
    const { host, hinges } = setup();
    await host.stream(FOLD);
    await Promise.all([host.fold(FOLD, 0), host.fold(FOLD, 180)]);
    expect(hinges.at(-1)).toBe(180);
  });

  it("does not fold one without a hinge", async () => {
    const { host } = setup({ folds: false });
    await host.stream(FOLD);
    expect((await host.shape(FOLD)).hinge).toBeUndefined();
    await expect(host.fold(FOLD, 0)).rejects.toThrow("접을 수 없는");
  });

  it("turns one on and says so only when it takes commands", async () => {
    const { host, start } = setup({ on: false, keptOff: [FOLD] });
    expect(await host.list()).toEqual([expect.objectContaining({ udid: FOLD, booted: false, keptOff: true })]);
    await Promise.all([host.boot(FOLD), host.boot(FOLD)]);
    expect(start).toHaveBeenCalledExactlyOnceWith("Galaxy_Fold");
    expect(await host.list()).toEqual([expect.objectContaining({ booted: true, keptOff: false, serial: "emulator-5560" })]);
  });

  it("fails at once when the emulator goes away while it starts", async () => {
    const { host, state } = setup({ on: false });
    state.diesAtStart = true;
    await expect(host.boot(FOLD)).rejects.toThrow("켜지 못했어요");
  });

  it("waits for one that something else is starting, and starts no second one", async () => {
    const { host, state, start } = setup({ on: false });
    state.device = { ...state.device, starting: true };
    const booted = host.boot(FOLD);
    await new Promise((resolve) => setTimeout(resolve, 10));
    state.device = { ...state.device, starting: false, serial: "emulator-5554" };
    await booted;
    expect(start).not.toHaveBeenCalled();
  });

  it("gives up on a screen that never sends a picture", async () => {
    const { host, state, links } = setup();
    state.silent = true;
    await expect(host.stream(FOLD)).rejects.toThrow("화면을 켜지 못했어요");
    expect(links[0]?.stop).toHaveBeenCalled();
  });

  it("knows the turn also when the encoder rounded the picture's size", async () => {
    const { host, links, state } = setup();
    await host.stream(FOLD);
    state.pose = { turned: 90, panel: cover };
    links[0]?.push(session({ width: 1968, height: 1248 }));
    await vi.waitFor(async () => expect(await host.shape(FOLD)).toMatchObject({ width: 1968, turned: 90 }));
  });

  it("keeps one a person turned off marked, until it is on again", async () => {
    const { host, state } = setup();
    await host.shutDown(FOLD);
    expect(await host.list()).toEqual([expect.objectContaining({ booted: false, keptOff: true })]);
    state.device = { ...state.device, serial: "emulator-5554" };
    expect(await host.list()).toEqual([expect.objectContaining({ booted: true, keptOff: false })]);
    expect(state.keptOff).toEqual([]);
  });

  it("ends one by force that does not go off when asked", async () => {
    const { host, state, ends } = setup();
    state.deaf = true;
    await host.shutDown(FOLD);
    expect(ends).toEqual([true]);
    expect(await host.list()).toEqual([expect.objectContaining({ booted: false, keptOff: true })]);
  });

  it("uses no force on one that goes off by itself", async () => {
    const { host, ends } = setup();
    await host.shutDown(FOLD);
    expect(ends).toEqual([]);
  });

  it("shows one that is stuck on its way up as busy, and turns it off", async () => {
    const { host, state, ends } = setup({ on: false });
    Object.assign(state, { stuck: true, device: { ...state.device, starting: true } });
    expect(await host.list()).toEqual([expect.objectContaining({ booted: false, busy: true })]);
    await host.shutDown(FOLD);
    expect(ends).toEqual([false, true]);
    expect((await host.list())[0]).not.toHaveProperty("busy");
  });

  it("does not start one again that a person turned off while it was waited for", async () => {
    const { host, state, start } = setup({ on: false });
    state.device = { ...state.device, starting: true };
    const booted = host.boot(FOLD);
    const failed = expect(booted).rejects.toThrow("켜는 동안 껐어요");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await host.shutDown(FOLD);
    await failed;
    expect(start).not.toHaveBeenCalled();
  });

  it("starts one recording however often it is asked", async () => {
    const { host, recorder } = setup();
    const asked = await Promise.allSettled([host.startRecording(FOLD), host.startRecording(FOLD)]);
    expect(asked.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    expect(recorder.discard).not.toHaveBeenCalled();
  });

  it("does not lose a recording started while the one before it is saved", async () => {
    const { host, links, recorder } = setup();
    const saved = Promise.withResolvers<number>();
    recorder.finish.mockReturnValueOnce(saved.promise);
    await host.startRecording(FOLD);
    const first = host.stopRecording(FOLD, "/kept/1.mp4");
    await vi.waitFor(() => expect(links[0]?.written).toHaveLength(2));
    links[0]?.push({ kind: "key", time: 9, data: Uint8Array.of(9), bytes: Uint8Array.of(9) });
    await vi.waitFor(() => expect(recorder.finish).toHaveBeenCalled());
    await host.startRecording(FOLD);
    saved.resolve(2);
    expect(await first).toBe(2);
    expect((await host.shape(FOLD)).recordingSince).toBeTypeOf("number");
  });

  it("records from a whole picture on, also while nobody looks, up to the moment it is stopped", async () => {
    const { host, links, recorder } = setup();
    await host.startRecording(FOLD);
    same(links[0]?.written.at(-1), RESET_VIDEO);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(links[0]?.stop).not.toHaveBeenCalled();
    expect((await host.shape(FOLD)).recordingSince).toBeTypeOf("number");
    links[0]?.push(session(cover));
    expect(recorder.push).toHaveBeenCalledWith(session(cover));
    const stopped = host.stopRecording(FOLD, "/kept/recording.mp4");
    await vi.waitFor(() => expect(links[0]?.written.filter((message) => message[0] === RESET_VIDEO[0]).length).toBeGreaterThan(1));
    links[0]?.push({ kind: "key", time: 9, data: Uint8Array.of(9), bytes: Uint8Array.of(9) });
    expect(await stopped).toBe(3.5);
    expect(recorder.finish).toHaveBeenCalledWith("/kept/recording.mp4");
    await vi.waitFor(() => expect(links[0]?.stop).toHaveBeenCalled());
  });
});
