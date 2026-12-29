import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SimulatorPress } from "@/common/simulator/types";
import { errorField, type ExecFileFn } from "@/server/shared/ports";
import { parseJson } from "@/server/shared/fallback";
import { cliFile, scriptEnv } from "./serveSim";

/** Something on the screen with a name, and its middle as a share of the upright picture. */
export interface ScreenElement {
  kind: string;
  label: string;
  value: string | null;
  x: number;
  y: number;
}

export interface DeviceApp {
  id: string;
  name: string;
}

/** What an agent needs beyond the card's own input, the same for both kinds of device. */
export interface DeviceHands {
  /** Writes the screen as it is into the file, as a JPEG the way the panel is built. */
  picture: (id: string, file: string) => Promise<void>;
  elements: (id: string) => Promise<ScreenElement[]>;
  /** Puts text into the field that has the cursor. */
  type: (id: string, text: string) => Promise<void>;
  key: (id: string, key: TypingKey) => Promise<void>;
  apps: (id: string) => Promise<DeviceApp[]>;
  openApp: (id: string, app: string) => Promise<void>;
  openLink: (id: string, url: string) => Promise<void>;
}

export const TYPING_KEYS = ["enter", "delete"] as const;
export type TypingKey = (typeof TYPING_KEYS)[number];

const share = (value: number) => Math.round(value * 1000) / 1000;
const onScreen = ({ x, y }: ScreenElement) => x >= 0 && x <= 1 && y >= 0 && y <= 1;

const iosScreenSchema = z.object({
  /** The upright screen the frames lie on, in points. */
  screen: z.object({ width: z.number().positive(), height: z.number().positive() }),
  elements: z.array(
    z.object({
      type: z.string().catch(""),
      label: z.string().catch(""),
      value: z.string().catch(""),
      enabled: z.boolean().catch(true),
      frame: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
    }),
  ),
});

/** An iOS screen's elements out of what serve-sim tells. */
export function iosElements(told: unknown): ScreenElement[] {
  const { screen, elements } = iosScreenSchema.parse(told);
  return elements
    .filter(({ label, value }) => label.trim() || value)
    .map(({ type, label, value, enabled, frame }) => ({
      kind: type,
      label: label.trim(),
      value: [value, enabled ? "" : "disabled"].filter(Boolean).join(", ") || null,
      x: share((frame.x + frame.width / 2) / screen.width),
      y: share((frame.y + frame.height / 2) / screen.height),
    }))
    .filter(onScreen);
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return decimal ? String.fromCodePoint(Number(decimal)) : (ENTITIES[name ?? ""] ?? whole);
  });

/** An Android screen's elements out of the window manager's size and uiautomator's dump, which holds only the window in front. A row that takes the press without a name is told by the texts in it. */
export function androidElements(told: string): ScreenElement[] {
  const [size = "", ...rest] = told.split("<hierarchy");
  const xml = rest.join("<hierarchy");
  if (!xml) throw new Error("화면의 요소를 읽지 못했어요");
  const [screenWidth = 0, screenHeight = 0] = (/cur=(\d+)x(\d+)/.exec(size) ?? []).slice(1).map(Number);
  const nodes = [...xml.matchAll(/<node ((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)].map(([, text = ""]) => new Map([...text.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)].map(([, name = "", double, single]) => [name, plain(double ?? single ?? "")])));
  const boxes = nodes.map((node) => (/^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(node.get("bounds") ?? "") ?? []).slice(1).map(Number));
  const width = screenWidth || Math.max(0, ...boxes.map((box) => box[2] ?? 0));
  const height = screenHeight || Math.max(0, ...boxes.map((box) => box[3] ?? 0));
  if (width === 0 || height === 0) return [];
  return nodes
    .flatMap((node, index): ScreenElement[] => {
      const [left, top, right, bottom] = boxes[index] ?? [];
      if (left === undefined || top === undefined || right === undefined || bottom === undefined) return [];
      const text = node.get("text") ?? "";
      const label = node.get("content-desc") || node.get("hint") || text;
      const kind = (node.get("class") ?? "").split(".").at(-1) ?? "";
      if (!label && kind !== "EditText") return [];
      const states = [label !== text ? text : "", node.get("checked") === "true" ? "checked" : "", node.get("focused") === "true" ? "focused" : "", node.get("enabled") === "false" ? "disabled" : ""].filter(Boolean);
      return [{ kind, label, value: states.join(", ") || null, x: share((left + right) / 2 / width), y: share((top + bottom) / 2 / height) }];
    })
    .filter(onScreen);
}

const APP_ID = /^[\w.-]+$/;
const LINK = /^[a-z][a-z0-9+.-]*:\S+$/i;

/** Refuses what adb's shell or a tool's options could read as something else. */
function checked(value: string, shape: RegExp, problem: string): string {
  if (!shape.test(value) || value.startsWith("-")) throw new Error(problem);
  return value;
}
const appId = (app: string) => checked(app, APP_ID, "앱 이름이 올바르지 않아요. 앱 목록에 나온 id를 쓰세요.");
const link = (url: string) => checked(url, LINK, "링크가 올바르지 않아요");
/** One word for the device's shell, whatever is in it. */
export const shellWord = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

const COMMAND_MS = 20_000;
const iosAppsSchema = z.record(z.string(), z.object({ CFBundleDisplayName: z.string().optional(), CFBundleName: z.string().optional() }));

/** The keyboard's own keys, by HID page and usage. */
const IOS_KEYS: Record<TypingKey, SimulatorPress> = { enter: { page: 7, usage: 40 }, delete: { page: 7, usage: 42 } };

export function iosHands(execFile: ExecFileFn, press: (id: string, key: SimulatorPress) => Promise<void>): DeviceHands {
  const simctl = async (...args: string[]) => (await execFile("xcrun", ["simctl", ...args], { timeout: COMMAND_MS, maxBuffer: 16 * 1024 * 1024 })).stdout;
  // It talks to the screen helper that already runs for this simulator and starts none.
  const helper = (...args: string[]) =>
    execFile(process.execPath, [cliFile(), ...args], { timeout: COMMAND_MS, maxBuffer: 16 * 1024 * 1024, env: scriptEnv() }).then(
      ({ stdout }) => stdout,
      (error: unknown) => {
        console.error("[device] serve-sim", args[0], errorField(error, "stderr") || error);
        throw new Error("시뮬레이터가 답하지 않아요");
      },
    );
  return {
    picture: async (id, file) => void (await helper("screenshot", file, "--format", "jpeg", "-d", id)),
    elements: async (id) => {
      const told = () => helper("ax", "-d", id);
      // The first time after the helper starts, the simulator is not ready to tell them.
      return iosElements(parseJson(await told().catch(told)));
    },
    type: async (id, text) => void (await helper("paste", "-d", id, "--", text)),
    key: async (id, key) => press(id, IOS_KEYS[key]),
    apps: async (id) => {
      // It answers in the old property-list text, which only plutil reads.
      const { stdout } = await execFile("/bin/sh", ["-c", 'xcrun simctl listapps "$1" | plutil -convert json -o - -', "sh", id], { timeout: COMMAND_MS, maxBuffer: 16 * 1024 * 1024 });
      return Object.entries(iosAppsSchema.parse(parseJson(stdout))).map(([app, names]) => ({ id: app, name: names.CFBundleDisplayName ?? names.CFBundleName ?? app }));
    },
    openApp: async (id, app) => void (await simctl("launch", id, appId(app))),
    openLink: async (id, url) => void (await simctl("openurl", id, link(url))),
  };
}

export interface AndroidHandsOptions {
  execFile: ExecFileFn;
  adb: string;
  serialOf: (id: string) => Promise<string>;
  /** Through the screen's own link, which takes any script; adb's own typing takes only English. */
  paste: (id: string, text: string) => Promise<void>;
}

const ANDROID_KEYS: Record<TypingKey, string> = { enter: "66", delete: "67" };
/** A file of its own for each reading, as two can run at once. */
const onDevice = (kind: string) => `/data/local/tmp/sia-agent-${randomUUID()}.${kind}`;

export function androidHands({ execFile, adb, serialOf, paste }: AndroidHandsOptions): DeviceHands {
  const run = async (id: string, ...args: string[]) => (await execFile(adb, ["-s", await serialOf(id), ...args], { timeout: COMMAND_MS, maxBuffer: 16 * 1024 * 1024 })).stdout;
  return {
    picture: async (id, file) => {
      const taken = onDevice("png");
      const png = `${file}.png`;
      await run(id, "shell", `screencap -p ${taken}`);
      await run(id, "pull", taken, png).finally(() => run(id, "shell", `rm -f ${taken}`));
      await execFile("sips", ["-s", "format", "jpeg", png, "--out", file], { timeout: COMMAND_MS });
      await execFile("rm", ["-f", png], { timeout: COMMAND_MS });
    },
    elements: async (id) => {
      const dump = onDevice("xml");
      return androidElements(await run(id, "shell", `dumpsys window displays | grep -m1 -o 'cur=[0-9]*x[0-9]*'; uiautomator dump ${dump} >/dev/null; cat ${dump}; rm -f ${dump}`));
    },
    type: paste,
    key: async (id, key) => void (await run(id, "shell", `input keyevent ${ANDROID_KEYS[key]}`)),
    apps: async (id) => {
      const [all, own] = await Promise.all([run(id, "shell", "cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER"), run(id, "shell", "pm list packages -3")]);
      const installed = new Set([...own.matchAll(/^package:(\S+)$/gm)].map(([, name]) => name));
      const names = new Set([...all.matchAll(/^\s*([\w.]+)\/\S+$/gm)].map(([, name = ""]) => name));
      // Android tells no names here; the ones a person installed come first.
      return [...names].toSorted((a, b) => Number(installed.has(b)) - Number(installed.has(a))).map((name) => ({ id: name, name }));
    },
    openApp: async (id, app) => {
      const told = await run(id, "shell", `monkey -p ${appId(app)} -c android.intent.category.LAUNCHER --pct-syskeys 0 1 2>&1 || true`);
      if (/No activities found/.test(told)) throw new Error(`${app} 앱이 이 기기에 없어요`);
      if (!told.includes("Events injected: 1")) {
        console.error("[device] app not opened", app, told);
        throw new Error(`${app} 앱을 열지 못했어요`);
      }
    },
    openLink: async (id, url) => {
      const told = await run(id, "shell", `am start -a android.intent.action.VIEW -d ${shellWord(link(url))} 2>&1`);
      if (/^Error/m.test(told)) throw new Error("이 링크를 여는 앱이 없어요");
    },
  };
}
