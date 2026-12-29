import { z } from "zod";
import { rawPoint } from "@/common/simulator/rotation";
import { androidId, isAndroidId, type ScreenShape, type Simulator, type SimulatorPress, type SimulatorTouch } from "@/common/simulator/types";
import { newEmulatorSchema, type NewEmulator } from "./createEmulator";
import { TYPING_KEYS, type DeviceHands } from "./deviceHands";

/** The card's own way to a device. */
export interface DeviceInput {
  list: () => Promise<Simulator[]>;
  boot: (id: string) => Promise<void>;
  /** Opens the screen when nobody looks at it, and keeps it open a while. */
  shape: (id: string) => Promise<ScreenShape>;
  touch: (id: string, touches: readonly SimulatorTouch[]) => Promise<void>;
  press: (id: string, press: SimulatorPress) => Promise<void>;
  fold: (id: string, degrees: number) => Promise<void>;
  turn: (id: string) => Promise<void>;
}

export interface DeviceToolDeps {
  input: (id: string) => DeviceInput;
  hands: (id: string) => DeviceHands;
  person: Pick<PersonAtDevice, "quiet">;
  createEmulator: (wanted: NewEmulator) => Promise<string>;
  /** Turns the picture in the file upright, and tells a copy small enough to read in base64. */
  upright: (file: string, rotation: number) => Promise<string>;
  newPicture: (options: { keep: boolean }) => Promise<string>;
  /** Puts the picture among the captures on the device's card. */
  keepOnCard: (id: string, file: string) => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
}

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
export interface ToolResult {
  content: Content[];
  isError?: boolean;
}

/** How long after a person's last press the device is theirs. */
const PERSON_MS = 3000;
const PERSON_PATIENCE_MS = 30_000;
const PERSON_POLL_MS = 500;

/** Remembers when a person last touched each device, so an agent does not press into their hands. */
export class PersonAtDevice {
  private readonly touched = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  note(id: string): void {
    this.touched.set(id, this.now());
  }

  /** Settles once the person let go; false when they did not for long. */
  async quiet(id: string): Promise<boolean> {
    const deadline = this.now() + PERSON_PATIENCE_MS;
    const free = () => this.now() - (this.touched.get(id) ?? -Infinity) >= PERSON_MS;
    while (!free()) {
      if (this.now() >= deadline) return false;
      await this.wait(PERSON_POLL_MS);
    }
    return true;
  }
}

const SWIPE_STEPS = 12;
const SWIPE_STEP_MS = 25;
const TAP_MS = 60;
const LONG_PRESS_MS = 800;
/** For an app to answer a press before it is looked at again. */
const SETTLE_MS = 700;
const ELEMENT_LIMIT = 120;

const LOCK: SimulatorPress = { page: 12, usage: 48 };
const POSES = { closed: 0, half: 130, open: 180 } as const;

const ratio = z.number().min(0).max(1);
const point = { x: ratio, y: ratio };
const RATIO = { type: "number", minimum: 0, maximum: 1 };
const at = { x: { ...RATIO, description: "From the left edge, 0 to 1" }, y: { ...RATIO, description: "From the top edge, 0 to 1" } };
const object = (properties: Record<string, unknown>, required: string[] = Object.keys(properties)) => ({ type: "object", properties, required });

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

interface Tool {
  description: string;
  inputSchema: Record<string, unknown>;
  /** What the person reads while it runs. */
  label: string;
  /** Waits for the person's hands to leave the device first. */
  operates: boolean;
  run: (id: string, args: unknown, deps: DeviceToolDeps) => Promise<ToolResult>;
}

/** A tool whose arguments are checked before it runs. */
function tool<Schema extends z.ZodType>(about: Omit<Tool, "run">, schema: Schema, run: (id: string, args: z.infer<Schema>, deps: DeviceToolDeps) => Promise<ToolResult>): Tool {
  return {
    ...about,
    run: async (id, args, deps) => {
      const parsed = schema.safeParse(args);
      return parsed.success ? run(id, parsed.data, deps) : fail(`Invalid arguments: ${z.prettifyError(parsed.error)}`);
    },
  };
}

async function look(id: string, deps: DeviceToolDeps, note: string): Promise<ToolResult> {
  const { rotation } = await deps.input(id).shape(id);
  const file = await deps.newPicture({ keep: false });
  await deps.hands(id).picture(id, file);
  const [data, elements] = await Promise.all([
    deps.upright(file, rotation),
    deps.hands(id).elements(id).catch((error: unknown) => {
      // A moving screen has none; the picture alone still tells where to press.
      console.warn("[device] elements unread", id, error instanceof Error ? error.message : error);
      return null;
    }),
  ]);
  const listed = elements?.slice(0, ELEMENT_LIMIT).map(({ kind, label, value, x, y }) => `${x},${y} ${kind} ${JSON.stringify(label)}${value ? ` = ${JSON.stringify(value)}` : ""}`);
  const rest = elements && elements.length > ELEMENT_LIMIT ? [`(${elements.length - ELEMENT_LIMIT} more left out)`] : [];
  const text = listed === undefined ? "The elements could not be read; go by the picture." : listed.length === 0 ? "No named elements; go by the picture." : ["Elements as x,y kind label:", ...listed, ...rest].join("\n");
  return { content: [{ type: "image", data, mimeType: "image/jpeg" }, { type: "text", text: `${note}${text}` }] };
}

/** Lets the app answer, then shows what came of it, which saves the agent a call. */
async function done(id: string, deps: DeviceToolDeps, what: string): Promise<ToolResult> {
  await deps.wait(SETTLE_MS);
  return look(id, deps, `${what} The screen now:\n`).catch((error: unknown) => {
    console.warn("[device] not seen after", what, error);
    return ok(`${what} The screen could not be read afterwards; use look.`);
  });
}

async function drag(id: string, from: { x: number; y: number }, to: { x: number; y: number }, holdMs: number, deps: DeviceToolDeps): Promise<void> {
  const input = deps.input(id);
  const { rotation } = await input.shape(id);
  const send = (type: SimulatorTouch["type"], place: { x: number; y: number }) => input.touch(id, [{ type, ...rawPoint(rotation, place) }]);
  const moves = from.x !== to.x || from.y !== to.y;
  await send("begin", from);
  try {
    await deps.wait(holdMs);
    for (const step of moves ? Array.from({ length: SWIPE_STEPS }, (_, index) => (index + 1) / SWIPE_STEPS) : []) {
      await send("move", { x: from.x * (1 - step) + to.x * step, y: from.y * (1 - step) + to.y * step });
      await deps.wait(SWIPE_STEP_MS);
    }
  } finally {
    // A finger left down would block the person too.
    await send("end", to);
  }
}

const TOOLS: Record<string, Tool> = {
  look: tool(
    { label: "화면 보는 중", operates: false, description: "See the device's screen: a picture, and the elements on it with their middle as x,y shares of the upright picture. Where they differ from the picture, trust the picture.", inputSchema: object({}) },
    z.object({}),
    (id, _args, deps) => look(id, deps, ""),
  ),
  tap: tool(
    { label: "누르는 중", operates: true, description: "Press a point on the screen and see what came of it. hold: true presses long.", inputSchema: object({ ...at, hold: { type: "boolean" } }, ["x", "y"]) },
    z.object({ ...point, hold: z.boolean().optional() }),
    async (id, { x, y, hold }, deps) => {
      await drag(id, { x, y }, { x, y }, hold ? LONG_PRESS_MS : TAP_MS, deps);
      return done(id, deps, `Pressed ${x},${y}.`);
    },
  ),
  swipe: tool(
    { label: "끄는 중", operates: true, description: "Drag a finger from one point to another. To see what is further down, drag upwards, such as from 0.5,0.75 to 0.5,0.3.", inputSchema: object({ from: object(at), to: object(at) }) },
    z.object({ from: z.object(point), to: z.object(point) }),
    async (id, { from, to }, deps) => {
      await drag(id, from, to, 0, deps);
      return done(id, deps, "Dragged.");
    },
  ),
  type_text: tool(
    { label: "글자 넣는 중", operates: true, description: "Put text, in any language, into the field that has the cursor. Tap the field first.", inputSchema: object({ text: { type: "string" } }) },
    z.object({ text: z.string().min(1).max(5000) }),
    async (id, { text }, deps) => {
      await deps.input(id).shape(id);
      await deps.hands(id).type(id, text);
      return done(id, deps, "Typed.");
    },
  ),
  press: tool(
    { label: "버튼 누르는 중", operates: true, description: "Press a button: home, back (Android only), app_switcher, lock, or the keyboard's enter or delete.", inputSchema: object({ button: { type: "string", enum: ["home", "back", "app_switcher", "lock", ...TYPING_KEYS] } }) },
    z.object({ button: z.enum(["home", "back", "app_switcher", "lock", ...TYPING_KEYS]) }),
    async (id, { button }, deps) => {
      if (button === "back" && !isAndroidId(id)) return fail("An iPhone has no back button; tap the app's own, or drag in from the left edge.");
      await deps.input(id).shape(id);
      if (button === "enter" || button === "delete") await deps.hands(id).key(id, button);
      else await deps.input(id).press(id, button === "lock" ? LOCK : { key: button });
      return done(id, deps, `Pressed ${button}.`);
    },
  ),
  fold: tool(
    { label: "접고 펴는 중", operates: true, description: "Fold or unfold a folding device.", inputSchema: object({ pose: { type: "string", enum: Object.keys(POSES) } }) },
    z.object({ pose: z.enum(["closed", "half", "open"]) }),
    async (id, { pose }, deps) => {
      const { hinge } = await deps.input(id).shape(id);
      if (hinge === undefined) return fail("This device does not fold.");
      await deps.input(id).fold(id, POSES[pose]);
      // The other panel needs a moment for its first picture.
      await deps.wait(2000);
      return done(id, deps, `Folded: ${pose}.`);
    },
  ),
  turn: tool(
    { label: "돌리는 중", operates: true, description: "Turn the device a quarter clockwise. The app follows only when it can and the lock screen is off.", inputSchema: object({}) },
    z.object({}),
    async (id, _args, deps) => {
      await deps.input(id).shape(id);
      await deps.input(id).turn(id);
      await deps.wait(1500);
      return done(id, deps, "Turned.");
    },
  ),
  capture: tool(
    { label: "캡처하는 중", operates: false, description: "Take a screenshot for the person. It is put on the device's card on their canvas.", inputSchema: object({}) },
    z.object({}),
    async (id, _args, deps) => {
      const file = await takePicture(id, deps);
      return ok((await deps.keepOnCard(id, file)) ? `Saved ${file} and put it on the card.` : `Saved ${file}. The device is not on the canvas, so no card shows it.`);
    },
  ),
  list_apps: tool(
    { label: "앱 찾는 중", operates: false, description: "The apps on the device with the id open_app takes. On Android the ones the person installed come first.", inputSchema: object({}) },
    z.object({}),
    async (id, _args, deps) => ok((await deps.hands(id).apps(id)).map((app) => (app.name === app.id ? app.id : `${app.id} ${app.name}`)).join("\n")),
  ),
  open_app: tool(
    { label: "앱 여는 중", operates: true, description: "Open an app by its id from list_apps.", inputSchema: object({ app: { type: "string" } }) },
    z.object({ app: z.string().min(1) }),
    async (id, { app }, deps) => {
      await deps.hands(id).openApp(id, app);
      await deps.wait(SETTLE_MS);
      return done(id, deps, `Opened ${app}.`);
    },
  ),
  open_link: tool(
    { label: "링크 여는 중", operates: true, description: "Open a web address or an app's deep link on the device.", inputSchema: object({ url: { type: "string" } }) },
    z.object({ url: z.string().min(1).max(4000) }),
    async (id, { url }, deps) => {
      await deps.hands(id).openLink(id, url);
      await deps.wait(SETTLE_MS);
      return done(id, deps, "Opened the link.");
    },
  ),
  turn_on: tool(
    { label: "기기 켜는 중", operates: false, description: "Turn this device on; it can take a minute. One the person turned off is turned on only when they asked for it: asked: true.", inputSchema: object({ asked: { type: "boolean" } }, []) },
    z.object({ asked: z.boolean().optional() }),
    async (id, { asked }, deps) => {
      const device = (await deps.input(id).list()).find(({ udid }) => udid === id);
      if (!device) return fail("This device is gone from this Mac.");
      if (device.booted) return ok("It is on already.");
      if (device.keptOff && asked !== true) return fail("The person turned this device off. Ask before turning it on.");
      await deps.input(id).boot(id);
      return ok("It is on now.");
    },
  ),
  create_emulator: tool(
    {
      label: "에뮬레이터 만드는 중",
      operates: false,
      description:
        "Make a new Android emulator of a given screen size on this Mac. Sizes are pixels. A folding one gets cover, its outer screen, and width and height are then the open inner screen. It shows in the device list of a new card; you cannot operate it from this conversation.",
      inputSchema: object(
        {
          name: { type: "string", description: "English letters, digits, spaces, dots and dashes" },
          width: { type: "integer" },
          height: { type: "integer" },
          density: { type: "integer", description: "Dots per inch, 420 when left out" },
          cover: object({ width: { type: "integer" }, height: { type: "integer" } }),
        },
        ["name", "width", "height"],
      ),
    },
    newEmulatorSchema,
    async (_id, wanted, deps) => {
      const avd = await deps.createEmulator(wanted);
      return ok(`Made ${avd.replaceAll("_", " ")} (${androidId(avd)}). The person picks it in the device list of a new simulator card.`);
    },
  ),
};

/** A picture of the screen as it is now, upright, in a file that stays. */
export async function takePicture(id: string, deps: Pick<DeviceToolDeps, "input" | "hands" | "newPicture" | "upright">): Promise<string> {
  const { rotation } = await deps.input(id).shape(id);
  const file = await deps.newPicture({ keep: true });
  await deps.hands(id).picture(id, file);
  if (rotation !== 0) await deps.upright(file, rotation);
  return file;
}

export const DEVICE_SERVER = "device";
export const deviceToolLabel = (name: string): string | null => TOOLS[name.replace(`mcp__${DEVICE_SERVER}__`, "")]?.label ?? null;

export async function callDeviceTool(id: string, name: string, args: unknown, deps: DeviceToolDeps): Promise<ToolResult> {
  const found = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!found) return fail(`Unknown tool ${name}.`);
  try {
    if (found.operates && !(await deps.person.quiet(id))) return fail("The person is using the device now. Stop here and tell them what is left to do.");
    return await found.run(id, args, deps);
  } catch (error) {
    console.error("[device]", name, id, error);
    return fail(error instanceof Error ? error.message : String(error));
  }
}

const PROTOCOL_VERSION = "2025-06-18";
const messageSchema = z.object({ method: z.string(), id: z.union([z.string(), z.number()]).optional(), params: z.record(z.string(), z.unknown()).optional() });

/** Answers one message of the agent's MCP client; null for one that wants no answer. */
export async function handleDeviceMessage(id: string, body: unknown, deps: DeviceToolDeps): Promise<Record<string, unknown> | null> {
  const message = messageSchema.safeParse(body);
  if (!message.success) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  const { method, id: call, params = {} } = message.data;
  if (call === undefined) return null;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: call, result });
  switch (method) {
    case "initialize":
      return reply({ protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: DEVICE_SERVER, version: "1.0.0" } });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: Object.entries(TOOLS).map(([name, { description, inputSchema }]) => ({ name, description, inputSchema })) });
    case "tools/call":
      return reply(await callDeviceTool(id, typeof params.name === "string" ? params.name : "", params.arguments ?? {}, deps));
    default:
      return { jsonrpc: "2.0", id: call, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}
