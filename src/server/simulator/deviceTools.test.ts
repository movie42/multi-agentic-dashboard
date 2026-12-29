import { describe, expect, it, vi } from "vitest";
import type { ScreenShape, Simulator, SimulatorTouch } from "@/common/simulator/types";
import { callDeviceTool, handleDeviceMessage, PersonAtDevice, type DeviceToolDeps } from "./deviceTools";

const PHONE = "310A25DE-1411-47DE-BC7B-3CB38FED0CA5";
const GALAXY = "android:Galaxy";

function setUp({ rotation = 0, hinge, quiet = true, device = {} }: { rotation?: ScreenShape["rotation"]; hinge?: number; quiet?: boolean; device?: Partial<Simulator> } = {}) {
  const touches: SimulatorTouch[] = [];
  const input = {
    list: vi.fn(async () => [{ udid: GALAXY, name: "Galaxy", os: "Android 16", booted: true, touchBlocked: false, keptOff: false, ...device }]),
    boot: vi.fn(async () => undefined),
    shape: vi.fn(async (): Promise<ScreenShape> => ({ rotation, width: 100, height: 200, ...(hinge === undefined ? {} : { hinge }) })),
    touch: vi.fn(async (_id: string, sent: readonly SimulatorTouch[]) => void touches.push(...sent)),
    press: vi.fn(async () => undefined),
    fold: vi.fn(async () => undefined),
    turn: vi.fn(async () => undefined),
  };
  const hands = {
    picture: vi.fn(async () => undefined),
    elements: vi.fn(async () => [{ kind: "Button", label: "로그인", value: null, x: 0.5, y: 0.8 }]),
    type: vi.fn(async () => undefined),
    key: vi.fn(async () => undefined),
    apps: vi.fn(async () => [{ id: "com.shop", name: "가게" }]),
    openApp: vi.fn(async () => undefined),
    openLink: vi.fn(async () => undefined),
  };
  const deps: DeviceToolDeps = {
    input: () => input,
    hands: () => hands,
    person: { quiet: vi.fn(async () => quiet) },
    createEmulator: vi.fn(async () => "New_Phone"),
    upright: vi.fn(async () => "cGljdHVyZQ=="),
    newPicture: vi.fn(async () => "/kept/screen.jpg"),
    keepOnCard: vi.fn(async () => true),
    wait: async () => undefined,
  };
  return { deps, input, hands, touches };
}

const textOf = (result: { content: { type: string; text?: string }[] }) => result.content.map((part) => part.text ?? "").join("\n");

describe("callDeviceTool", () => {
  it("shows the picture with what can be pressed and where", async () => {
    const { deps } = setUp();
    const seen = await callDeviceTool(GALAXY, "look", {}, deps);
    expect(seen.content[0]).toEqual({ type: "image", data: "cGljdHVyZQ==", mimeType: "image/jpeg" });
    expect(textOf(seen)).toContain('0.5,0.8 Button "로그인"');
  });

  it("still shows the picture when the elements cannot be read", async () => {
    const { deps, hands } = setUp();
    hands.elements.mockRejectedValue(new Error("busy"));
    const seen = await callDeviceTool(GALAXY, "look", {}, deps);
    expect(seen.isError).toBeUndefined();
    expect(seen.content[0]?.type).toBe("image");
  });

  it("does not press while a person uses the device, but may still look", async () => {
    const { deps, input } = setUp({ quiet: false });
    expect((await callDeviceTool(GALAXY, "tap", { x: 0.5, y: 0.5 }, deps)).isError).toBe(true);
    expect(input.touch).not.toHaveBeenCalled();
    expect((await callDeviceTool(GALAXY, "look", {}, deps)).isError).toBeUndefined();
  });

  it("presses the place meant on a screen that is turned", async () => {
    const { deps, touches } = setUp({ rotation: 90 });
    await callDeviceTool(PHONE, "tap", { x: 0.2, y: 0.1 }, deps);
    expect(touches).toEqual([
      { type: "begin", x: 0.1, y: 0.8 },
      { type: "end", x: 0.1, y: 0.8 },
    ]);
  });

  it("drags in order from the start to the end", async () => {
    const { deps, touches } = setUp();
    await callDeviceTool(GALAXY, "swipe", { from: { x: 0.5, y: 0.8 }, to: { x: 0.5, y: 0.2 } }, deps);
    expect(touches[0]).toEqual({ type: "begin", x: 0.5, y: 0.8 });
    expect(touches.at(-1)).toEqual({ type: "end", x: 0.5, y: 0.2 });
    const heights = touches.map(({ y }) => y);
    expect(heights).toEqual(heights.toSorted((a, b) => b - a));
  });

  it("lifts the finger also when a drag breaks off", async () => {
    const { deps, input, touches } = setUp();
    input.touch.mockImplementation(async (_id, sent) => {
      if (sent[0]?.type === "move") throw new Error("lost");
      touches.push(...sent);
    });
    expect((await callDeviceTool(GALAXY, "swipe", { from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }, deps)).isError).toBe(true);
    expect(touches.at(-1)?.type).toBe("end");
  });

  it("refuses a place off the screen", async () => {
    const { deps, input } = setUp();
    expect((await callDeviceTool(GALAXY, "tap", { x: 540, y: 1200 }, deps)).isError).toBe(true);
    expect(input.touch).not.toHaveBeenCalled();
  });

  it("knows an iPhone has no back button and which devices fold", async () => {
    const { deps, input } = setUp();
    expect((await callDeviceTool(PHONE, "press", { button: "back" }, deps)).isError).toBe(true);
    expect((await callDeviceTool(PHONE, "fold", { pose: "closed" }, deps)).isError).toBe(true);
    expect(input.fold).not.toHaveBeenCalled();
    const folding = setUp({ hinge: 180 });
    await callDeviceTool(GALAXY, "fold", { pose: "half" }, folding.deps);
    expect(folding.input.fold).toHaveBeenCalledWith(GALAXY, 130);
  });

  it("turns one the person turned off on only when they asked", async () => {
    const { deps, input } = setUp({ device: { booted: false, keptOff: true } });
    expect((await callDeviceTool(GALAXY, "turn_on", {}, deps)).isError).toBe(true);
    expect(input.boot).not.toHaveBeenCalled();
    await callDeviceTool(GALAXY, "turn_on", { asked: true }, deps);
    expect(input.boot).toHaveBeenCalledWith(GALAXY);
  });

  it("puts a capture on the card and keeps its file", async () => {
    const { deps } = setUp();
    expect(textOf(await callDeviceTool(GALAXY, "capture", {}, deps))).toContain("/kept/screen.jpg");
    expect(deps.newPicture).toHaveBeenCalledWith({ keep: true });
    expect(deps.keepOnCard).toHaveBeenCalledWith(GALAXY, "/kept/screen.jpg");
  });
});

describe("handleDeviceMessage", () => {
  it("lists the tools and has none that deletes a device", async () => {
    const { deps } = setUp();
    const listed = JSON.stringify(await handleDeviceMessage(GALAXY, { jsonrpc: "2.0", id: 1, method: "tools/list" }, deps));
    expect(listed).toContain('"tap"');
    expect(listed).not.toMatch(/"name":"[^"]*(delete|erase|remove)/);
  });

  it("answers no notification, and names an unknown tool", async () => {
    const { deps } = setUp();
    expect(await handleDeviceMessage(GALAXY, { jsonrpc: "2.0", method: "notifications/initialized" }, deps)).toBeNull();
    expect(JSON.stringify(await handleDeviceMessage(GALAXY, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "toString" } }, deps))).toContain("Unknown tool");
  });
});

describe("PersonAtDevice", () => {
  const clock = () => {
    const time = { now: 100_000 };
    const person = new PersonAtDevice(() => time.now, async (ms) => void (time.now += ms));
    return { time, person };
  };

  it("waits until the person let go of that device", async () => {
    const { time, person } = clock();
    person.note(GALAXY);
    expect(await person.quiet(PHONE)).toBe(true);
    expect(time.now).toBe(100_000);
    expect(await person.quiet(GALAXY)).toBe(true);
    expect(time.now).toBe(103_000);
  });

  it("gives up when the person goes on", async () => {
    const time = { now: 0 };
    const person: PersonAtDevice = new PersonAtDevice(() => time.now, async (ms) => {
      time.now += ms;
      person.note(GALAXY);
    });
    person.note(GALAXY);
    expect(await person.quiet(GALAXY)).toBe(false);
  });
});
