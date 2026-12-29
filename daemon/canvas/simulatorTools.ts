import { androidId, isAndroidId, type Simulator } from "../../src/common/simulator/types.ts";
import { receiverOf } from "../../src/common/sketch/screenComments.ts";
import type { SketchItem, SketchSimulator } from "../../src/common/sketch/types.ts";
import { agentOf } from "./canvasBoard.ts";

type Boards = Record<string, SketchItem[]>;
type Device = Pick<Simulator, "udid" | "name">;
type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

/** `taken`: it is on the canvas already, joined to another open session. */
export type Shown = "placed" | "joined" | "yours" | "taken";

export interface SimulatorAccess {
  list: () => Promise<Simulator[]>;
  /** Settles once the simulator takes commands. */
  boot: (udid: string) => Promise<void>;
  show: (sessionId: string, device: Device) => Promise<Shown>;
}

/** The canvas of every project; a session's box is always on it. */
const ALL_CANVAS = ":all";
const SIZE = { w: 320, h: 720 };

/** The boards with the simulator beside the session's box and joined to it; null when nothing changes. */
export function showOnCanvas(boards: Boards, sessionId: string, device: Device, alive: (id: string) => boolean, newId: () => string): { boards: Boards | null; shown: Shown } {
  const shape = agentOf(boards, sessionId);
  const key = shape?.key ?? ALL_CANVAS;
  const end = shape?.agent.id ?? sessionId;
  const items = boards[key] ?? [];
  const arrowFrom = (from: string): SketchItem => ({ kind: "arrow", id: newId(), x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from, to: end });
  const there = items.find((item): item is SketchSimulator => item.kind === "simulator" && item.device?.udid === device.udid);
  if (there) {
    const receiver = receiverOf(there.id, items);
    if (receiver === sessionId) return { boards: null, shown: "yours" };
    if (receiver !== null && alive(receiver)) return { boards: null, shown: "taken" };
    return { boards: { ...boards, [key]: [...items, arrowFrom(there.id)] }, shown: "joined" };
  }
  const placed: SketchItem = { kind: "simulator", id: newId(), x: 0, y: 0, ...SIZE, color: "ink", device: { udid: device.udid, name: device.name }, beside: end };
  return { boards: { ...boards, [key]: [...items, placed, arrowFrom(placed.id)] }, shown: "placed" };
}

export const SIMULATOR_TOOLS = [
  {
    name: "list_simulators",
    description: "List the iOS simulators and Android emulators on this Mac: udid, name, system version, whether each is on, whether the person turned it off (keptOff), and the adb serial of an Android emulator that is on.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "show_simulator",
    description:
      "Show an iOS simulator or an Android emulator live on the person's sia canvas, beside your session and joined to it by an arrow, and turn it on. It needs no Simulator, Device Hub or emulator window. It answers once the device is on, which can take a minute, and tells the adb serial of an Android emulator. One already on the canvas is not added twice.",
    inputSchema: {
      type: "object",
      properties: {
        device: { type: "string", description: "The device's udid, or its name as list_simulators gives it; for an Android emulator its AVD name works too" },
        turn_on: { type: "boolean", description: "true only when the person asked to turn on a simulator that list_simulators marks keptOff" },
      },
      required: ["device"],
    },
  },
];

const SIMULATOR_TOOL_NAMES: ReadonlySet<string> = new Set(SIMULATOR_TOOLS.map((tool) => tool.name));
export const isSimulatorTool = (name: string): boolean => SIMULATOR_TOOL_NAMES.has(name);

export const SIMULATOR_RULE =
  "iOS simulators show live on the person's sia canvas. To run, show or check an iOS app, call show_simulator first (list_simulators names them), then build, install and launch into that udid with xcodebuild and xcrun simctl. Do not open the Simulator app or Device Hub to show it, even when a project note says to: the canvas needs neither, and Device Hub takes the canvas's touch input away. The person touches, comments on, captures and records the screen there and sends that to the session its arrow joins, with file paths to open. Android emulators show there the same way: call show_simulator with the emulator's name instead of starting it yourself, then build, and install and launch with adb -s and the serial it answers. Give -s in every adb command: a real phone may be plugged in too, and it is not to be touched unless the person asks.";

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const SHOWN_TEXT: Record<Shown, string> = {
  placed: "is on the sia canvas beside the session, joined to it by an arrow",
  joined: "was already on the sia canvas and is now joined to the session by an arrow",
  yours: "is already on the sia canvas, joined to the session",
  taken: "is already on the sia canvas, joined to another session, which gets the person's comments and recordings; that arrow was left as it is",
};

/** The one meant by a udid or a name; of several with that name, the only one that runs. */
function pick(simulators: readonly Simulator[], wanted: string): Simulator[] {
  const same = (value: string) => value.toLowerCase() === wanted.toLowerCase();
  const found = simulators.filter(({ udid, name }) => same(udid) || same(name) || udid.toLowerCase() === androidId(wanted).toLowerCase());
  const running = found.filter(({ booted }) => booted);
  return running.length === 1 ? running : found;
}

const adbOf = (device: Simulator | undefined) => (device?.serial ? ` Reach it with adb -s ${device.serial}.` : "");

/** `sessionId` is the session the simulator goes beside. */
export async function callSimulatorTool(sessionId: string, name: string, args: Record<string, unknown>, access: SimulatorAccess | undefined): Promise<ToolResult> {
  if (!access) return fail("Simulators are not reachable from here.");
  try {
    const simulators = await access.list();
    if (name === "list_simulators") return ok(JSON.stringify(simulators.map(({ udid, name: label, os, booted, keptOff, serial }) => ({ udid, name: label, os, booted, keptOff, serial })), null, 2));
    const wanted = typeof args.device === "string" ? args.device.trim() : "";
    const found = pick(simulators, wanted);
    const [device] = found;
    if (!device) return fail(`No simulator called ${wanted || "(empty)"}. list_simulators shows them.`);
    if (found.length > 1) return fail(`Several simulators are called ${wanted}; give the udid: ${found.map(({ udid, os }) => `${udid} (${os})`).join(", ")}.`);
    if (device.keptOff && args.turn_on !== true) return fail(`The person turned ${device.name} off. Ask before turning it on; when they want it on, call again with turn_on: true.`);
    const shown = `${device.name} (${device.os}, udid ${device.udid}) ${SHOWN_TEXT[await access.show(sessionId, { udid: device.udid, name: device.name })]}.`;
    if (device.booted) return ok(`${shown} It is on.${adbOf(device)}`);
    const failure = await access.boot(device.udid).then(() => null, messageOf);
    if (failure !== null) return fail(`${shown} It did not turn on: ${failure}`);
    // An emulator gets its serial only when it is turned on.
    const started = isAndroidId(device.udid) ? (await access.list()).find(({ udid }) => udid === device.udid) : undefined;
    return ok(`${shown} It is on now.${adbOf(started)}`);
  } catch (error) {
    return fail(messageOf(error));
  }
}
