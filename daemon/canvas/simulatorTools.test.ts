import { describe, expect, it, vi } from "vitest";
import type { Simulator } from "../../src/common/simulator/types.ts";
import type { SketchItem } from "../../src/common/sketch/types.ts";
import { conductorInstructions, toolsFor } from "../orchestration/conductorMcp.ts";
import { SESSION_TOOLS, sessionInstructions } from "../session/sessionTools.ts";
import { callSimulatorTool, showOnCanvas, type SimulatorAccess } from "./simulatorTools.ts";

const PHONE = { udid: "D9BEC55E-CFFD-437C-86D9-1474AA7074DD", name: "iPhone 18 Pro" };
const box = { x: 0, y: 0, w: 320, h: 720, color: "ink" } as const;
const phone: SketchItem = { kind: "simulator", id: "sim", ...box, device: PHONE };
const arrowTo = (to: string): SketchItem => ({ kind: "arrow", id: `to-${to}`, x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "sim", to });
const ids = () => {
  const made = ["n1", "n2"];
  return () => made.shift() ?? "more";
};
const show = (boards: Record<string, SketchItem[]>, alive = true) => showOnCanvas(boards, "me", PHONE, () => alive, ids());

describe("a simulator a session puts on the canvas", () => {
  it("goes beside that session on the canvas of every project, joined to it by an arrow", () => {
    expect(show({})).toEqual({
      shown: "placed",
      boards: {
        ":all": [
          { kind: "simulator", id: "n1", ...box, device: PHONE, beside: "me" },
          { kind: "arrow", id: "n2", x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "n1", to: "me" },
        ],
      },
    });
  });

  it("goes beside the shape that holds the session, on that shape's canvas", () => {
    const agent: SketchItem = { kind: "agent", id: "shape", ...box, shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: "me" };
    expect(show({ "/repo": [agent] }).boards?.["/repo"]).toEqual([agent, expect.objectContaining({ kind: "simulator", beside: "shape" }), expect.objectContaining({ kind: "arrow", to: "shape" })]);
  });

  it("is not put there twice, and only gets an arrow when it reaches no session", () => {
    expect(show({ ":all": [phone] })).toEqual({ shown: "joined", boards: { ":all": [phone, { ...arrowTo("me"), id: "n1" }] } });
    expect(show({ ":all": [phone, arrowTo("me")] })).toEqual({ shown: "yours", boards: null });
    expect(show({ ":all": [phone, arrowTo("other")] })).toEqual({ shown: "taken", boards: null });
    expect(show({ ":all": [phone, arrowTo("closed")] }, false).shown).toBe("joined");
  });
});

const simulator = (more: Partial<Simulator> = {}): Simulator => ({ ...PHONE, os: "iOS 27.2", booted: false, touchBlocked: false, keptOff: false, ...more });
const access = (simulators: Simulator[]) => ({ list: async () => simulators, boot: vi.fn(async () => {}), show: vi.fn<SimulatorAccess["show"]>(async () => "placed") });
const textOf = async (name: string, args: Record<string, unknown>, to: SimulatorAccess | undefined) => {
  const result = await callSimulatorTool("me", name, args, to);
  return { text: result.content[0]?.text ?? "", failed: result.isError === true };
};

describe("the simulator tools", () => {
  it("shows a simulator by its name and turns it on before answering", async () => {
    const to = access([simulator()]);
    const { text, failed } = await textOf("show_simulator", { device: "iphone 18 pro" }, to);
    expect(failed).toBe(false);
    expect(text).toContain(PHONE.udid);
    expect(to.show).toHaveBeenCalledWith("me", PHONE);
    expect(to.boot).toHaveBeenCalledWith(PHONE.udid);
  });

  it("does not boot one that runs", async () => {
    const to = access([simulator({ booted: true })]);
    await textOf("show_simulator", { device: PHONE.udid }, to);
    expect(to.show).toHaveBeenCalled();
    expect(to.boot).not.toHaveBeenCalled();
  });

  it("leaves one the person turned off alone until the person asks for it", async () => {
    const to = access([simulator({ keptOff: true })]);
    expect((await textOf("show_simulator", { device: PHONE.udid }, to)).failed).toBe(true);
    expect(to.show).not.toHaveBeenCalled();
    expect((await textOf("show_simulator", { device: PHONE.udid, turn_on: true }, to)).failed).toBe(false);
    expect(to.boot).toHaveBeenCalledOnce();
  });

  it("asks for the id when several share the name, unless only one of them runs", async () => {
    const other = simulator({ udid: "14DA8C4C-BA80-4676-B918-B589C1F642EC", os: "iOS 26.4" });
    const { text, failed } = await textOf("show_simulator", { device: PHONE.name }, access([simulator(), other]));
    expect(failed).toBe(true);
    expect(text).toContain(other.udid);
    const one = access([simulator(), { ...other, booted: true }]);
    await textOf("show_simulator", { device: PHONE.name }, one);
    expect(one.show).toHaveBeenCalledWith("me", { udid: other.udid, name: other.name });
  });

  it("tells that the card is there even when the simulator did not turn on", async () => {
    const to = { ...access([simulator()]), boot: async () => Promise.reject(new Error("부팅 실패")) };
    const { text, failed } = await textOf("show_simulator", { device: PHONE.udid }, to);
    expect(failed).toBe(true);
    expect(text).toContain("부팅 실패");
  });

  it("shows an Android emulator by the name of its virtual device, and tells the adb serial it has once it is on", async () => {
    const emulator = simulator({ udid: "android:Galaxy_Z_Fold8_API_36", name: "Galaxy Z Fold8 API 36", os: "Android 16" });
    const to = access([simulator(), emulator]);
    to.boot.mockImplementation(async () => void (to.list = async () => [{ ...emulator, booted: true, serial: "emulator-5556" }]));
    const { text, failed } = await textOf("show_simulator", { device: "Galaxy_Z_Fold8_API_36" }, to);
    expect(failed).toBe(false);
    expect(to.boot).toHaveBeenCalledWith(emulator.udid);
    expect(text).toContain("adb -s emulator-5556");
    expect((await textOf("list_simulators", {}, to)).text).toContain('"serial": "emulator-5556"');
  });

  it("are known to sessions, conductors and sias, tools and instructions both", () => {
    [SESSION_TOOLS, toolsFor(false), toolsFor(true)].forEach((tools) => expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["list_simulators", "show_simulator"])));
    [sessionInstructions(), conductorInstructions(), conductorInstructions(true)].forEach((text) => expect(text).toContain("show_simulator"));
  });
});
