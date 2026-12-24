import { createWriteStream } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import WebSocket from "ws";
import { z } from "zod";
import { rotationOf } from "@/common/simulator/rotation";
import type { FoldingBody, SimulatorTouch } from "@/common/simulator/types";
import { errorCode, nodeExecFile } from "@/server/shared/ports";
import { type ScreenHelper, TOUCH_TAKEN_KEY } from "./SimulatorHost";
import { spawnTied } from "./spawnTied";
import { createDeviceTurn, ORIENTATIONS } from "./deviceTurn";
import { createPanelWatch } from "./panelWatch";
import { wakeFold } from "./wakeFold";

const START_TIMEOUT_MS = 20_000;
const POLL_MS = 150;
const ACK_TIMEOUT_MS = 3000;
/** serve-sim's socket tags: a touch going in, and its delivery report coming back. */
const TOUCH_TAG = 0x03;
const BUTTON_TAG = 0x04;
const ORIENTATION_TAG = 0x07;
const SCROLL_TAG = 0x0b;
const SCREEN_SIZE_TAG = 0x0d;
const ACK_TAG = 0x84;
/** Where the parts of the folding body lie on its picture; sent whenever that changes. */
const BODY_TAG = 0x83;
/** Sets a foldable's hinge; the helper sends no report for it. */
const POSE_TAG = 0x0e;

/** Half the panel's frames and a fifth of the helper's own bitrate still read well and keep a minute under 60 MB. */
const RECORDING_OPTIONS = "codec=h264&fps=30&bitrate=8000000";

/** It sends a picture of a still screen five times a second, so one this old means that none comes. */
const FROZEN_MS = 5000;
const diagnosticsSchema = z.object({
  sessions: z.array(z.object({ udid: z.string(), native: z.object({ capture: z.object({ last_frame_age_ms: z.number().nullish() }).nullish() }).nullish() })),
});

const recordingStartSchema = z.object({ token: z.string() });
const recordingSummarySchema = z.object({ duration: z.number() });

const bodySchema = z.object({
  hingeDegrees: z.number(),
  pieces: z.array(z.array(z.array(z.number()))),
  hardware: z.array(z.object({ x: z.number(), y: z.number(), angle: z.number() })).default([]),
});

const configSchema = z.object({ width: z.number(), height: z.number(), orientation: z.string().nullish(), hingeDegrees: z.number().optional() });

// Both the dev server (repo root) and the installed app (server folder) run beside node_modules.
export const cliFile = () => path.join(process.cwd(), "node_modules", "serve-sim", "dist", "serve-sim.js");
// In the installed app execPath is Electron, which runs a plain script only with this set.
export const scriptEnv = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: "1", SERVE_SIM_CONTROL: "0" });

/** serve-sim runs `open -ga Simulator` at every start and has no option against it, so its `open` does nothing. */
async function quietBin(): Promise<string> {
  const directory = path.join(os.tmpdir(), "agent-control", "serve-sim-bin");
  await mkdir(directory, { recursive: true });
  await symlink("/usr/bin/true", path.join(directory, "open")).catch((error: unknown) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  return directory;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (address && typeof address === "object" ? resolve(address.port) : reject(new Error("no free port"))));
    });
  });
}

const bytesOf = (data: WebSocket.RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data));

function connect(url: string, onMessage: (frame: Buffer) => void): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    // From the start: the helper tells what it knows as soon as the socket opens.
    socket.on("message", (data) => onMessage(bytesOf(data)));
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

/** Sends one input and waits until the simulator took it, so a drag keeps its order and a refusal is reported. */
function deliver(socket: WebSocket, tag: number, input: object, ack: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error) => {
      clearTimeout(timer);
      socket.off("message", onMessage);
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => done(new Error("시뮬레이터가 답하지 않아요")), ACK_TIMEOUT_MS);
    const onMessage = (data: WebSocket.RawData) => {
      const frame = bytesOf(data);
      if (frame[0] !== ACK_TAG) return;
      const reply: { ack: number; ok: boolean; error?: string } = JSON.parse(frame.subarray(1).toString("utf8"));
      if (reply.ack !== ack) return;
      if (!reply.ok) console.warn("[simulator] input refused", reply.error);
      done(reply.ok ? undefined : new Error("시뮬레이터가 터치를 받지 않았어요"));
    };
    socket.on("message", onMessage);
    socket.send(Buffer.concat([Buffer.from([tag]), Buffer.from(JSON.stringify({ ...input, ack }))]));
  });
}

export async function launchServeSim(udid: string, { folds }: { folds: boolean }): Promise<ScreenHelper> {
  const port = await freePort();
  const helper = spawnTied(process.execPath, [cliFile(), udid, "--port", String(port), "--host", "127.0.0.1", "--exit-on-simulator-shutdown"], { ...scriptEnv(), PATH: `${await quietBin()}:${process.env.PATH ?? ""}` });
  const ended = new AbortController();
  void helper.exited.then(() => ended.abort());
  helper.stderr.on("data", (chunk: Buffer) => console.warn("[simulator]", chunk.toString("utf8").trim()));

  const base = `127.0.0.1:${port}/helper/${udid}`;
  const deadline = Date.now() + START_TIMEOUT_MS;
  const ready = async (): Promise<void> => {
    if (ended.signal.aborted) throw new Error("시뮬레이터 화면을 켜지 못했어요");
    const ok = await fetch(`http://${base}/health`).then((response) => response.ok, () => false);
    if (ok) return;
    if (Date.now() > deadline) throw new Error("시뮬레이터 화면을 켜지 못했어요");
    await wait(POLL_MS);
    return ready();
  };
  const drawn: { body: FoldingBody | null } = { body: null };
  const noteBody = (frame: Buffer) => {
    if (frame[0] !== BODY_TAG) return;
    const { hingeDegrees, pieces, hardware } = bodySchema.parse(JSON.parse(frame.subarray(1).toString("utf8")));
    drawn.body = { hinge: hingeDegrees, pieces, buttons: hardware };
  };
  const socket = await ready()
    .then(() => connect(`ws://${base}/ws`, noteBody))
    .catch((error: unknown) => {
      helper.stop();
      throw error;
    });
  socket.on("error", (error) => console.warn("[simulator] socket", error));
  // Without its socket the helper still streams but takes no touch, so both end together.
  socket.once("close", helper.stop);

  const config = async () => configSchema.parse(await (await fetch(`http://${base}/config`)).json());
  // The helper looks at the simulator only once a stream was opened; until then it reports no size and no hinge.
  const looking = new AbortController();
  const look = async () => {
    const stream = await fetch(`http://${base}/stream.mjpeg`, { signal: looking.signal });
    await stream.body?.getReader().read();
    looking.abort();
  };
  const looked = look().catch((error: unknown) => console.warn("[simulator] first look failed", error));
  const fold = async (degrees: number) => socket.send(Buffer.concat([Buffer.from([POSE_TAG]), Buffer.from(JSON.stringify({ hinge: degrees }))]));
  const wake = async () => {
    await looked;
    if (!folds) return;
    await wakeFold({
      angle: async () => (await config()).hingeDegrees,
      fold,
      wait,
    }).catch((error: unknown) => console.warn("[simulator] fold state unknown", error));
  };
  // The screen shows at once; touches wait until the simulator takes them.
  const woken = wake();
  const queue = { last: woken, ack: 0 };
  const deliverAll = (tag: number, inputs: readonly object[]): Promise<void> => {
    const sent = queue.last.then(async () => {
      for (const input of inputs) await deliver(socket, tag, input, (queue.ack += 1));
    });
    queue.last = sent.catch(() => undefined);
    return sent;
  };
  /** The device as a person holds it; an app that does not turn keeps reporting its own way up. */
  const held: { orientation: string | null } = { orientation: null };
  const hold = (orientation: string) => {
    held.orientation = orientation;
    socket.send(Buffer.concat([Buffer.from([ORIENTATION_TAG]), Buffer.from(JSON.stringify({ orientation }))]));
  };
  const deviceTurn = createDeviceTurn();
  const litPanel = createPanelWatch();
  const recording: { token: string | null } = { token: null };
  return {
    streamUrl: `http://${base}/stream.mjpeg`,
    bodyUrl: `http://${base}/stream.3d.mjpeg`,
    touch: (touches: readonly SimulatorTouch[]) => deliverAll(TOUCH_TAG, touches),
    press: (press) => deliverAll(BUTTON_TAG, ["key" in press ? { button: press.key } : { button: "body", ...press, phase: "press" }]),
    scroll: (scroll) => deliverAll(SCROLL_TAG, [scroll]),
    turn: async () => {
      await looked;
      if (folds) return hold(deviceTurn.next(Date.now()));
      const orientation = held.orientation ?? (await config()).orientation ?? "portrait";
      hold(ORIENTATIONS[(ORIENTATIONS.indexOf(orientation) + 1) % ORIENTATIONS.length] ?? "portrait");
    },
    frozen: async () => {
      const { sessions } = diagnosticsSchema.parse(await (await fetch(`http://127.0.0.1:${port}/api/diagnostics`)).json());
      return (sessions.find((session) => session.udid === udid)?.native?.capture?.last_frame_age_ms ?? 0) > FROZEN_MS;
    },
    startRecording: async () => {
      const response = await fetch(`http://${base}/recording/start?${RECORDING_OPTIONS}`, { method: "POST" });
      if (!response.ok) throw new Error(`녹화를 시작하지 못했어요 (${response.status})`);
      recording.token = recordingStartSchema.parse(await response.json()).token;
    },
    stopRecording: async (file) => {
      const response = await fetch(`http://${base}/recording/stop?token=${recording.token ?? ""}`, { method: "POST" });
      if (!response.ok || !response.body) {
        console.error("[simulator] recording not saved", await response.text());
        throw new Error(`녹화를 저장하지 못했어요 (${response.status})`);
      }
      await response.body.pipeTo(Writable.toWeb(createWriteStream(file)));
      return recordingSummarySchema.parse(JSON.parse(response.headers.get("X-Serve-Sim-Recording") ?? "{}")).duration;
    },
    shape: async () => {
      await looked;
      const current = await config();
      const lit = folds ? litPanel({ ...current, hinge: current.hingeDegrees }, Date.now()) : null;
      if (lit) socket.send(Buffer.concat([Buffer.from([SCREEN_SIZE_TAG]), Buffer.from(JSON.stringify(lit))]));
      const rotation = folds ? deviceTurn.rotation(current, Date.now()) : rotationOf(current);
      // The helper draws the body upright until it is told how the device is held.
      const way = folds ? deviceTurn.held() : null;
      if (way && way !== (held.orientation ?? "portrait")) hold(way);
      return { ...(folds && drawn.body ? { body: drawn.body } : {}), rotation, width: current.width, height: current.height, ...(current.hingeDegrees === undefined ? {} : { hinge: current.hingeDegrees }) };
    },
    fold: async (degrees) => {
      await woken;
      // The named poses sweep the hinge like a hand does; a plain angle jumps.
      const pose = { 0: "closed", 130: "book", 180: "open" }[degrees];
      if (!pose) return fold(degrees);
      socket.send(Buffer.concat([Buffer.from([POSE_TAG]), Buffer.from(JSON.stringify({ pose }))]));
    },
    stop: helper.stop,
    exited: helper.exited,
  };
}

/** What serve-sim's own repair-input does, which gives up after five seconds on a busy Mac. */
export async function repairTouchInput(udid: string): Promise<void> {
  const run = (...command: string[]) => nodeExecFile("xcrun", ["simctl", "spawn", udid, ...command], { timeout: 60_000 });
  // backboardd must find the mark cleared when it comes back.
  await run("notifyutil", "-s", TOUCH_TAKEN_KEY, "0");
  await run("launchctl", "kickstart", "-k", "system/com.apple.backboardd");
}
