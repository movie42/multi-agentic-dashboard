import net from "node:net";
import path from "node:path";
import WebSocket from "ws";
import { z } from "zod";
import { rotationOf } from "@/common/simulator/rotation";
import type { SimulatorTouch } from "@/common/simulator/types";
import { nodeExecFile } from "@/server/shared/ports";
import { type ScreenHelper, TOUCH_TAKEN_KEY } from "./SimulatorHost";
import { spawnTied } from "./spawnTied";
import { wakeFold } from "./wakeFold";

const START_TIMEOUT_MS = 20_000;
const POLL_MS = 150;
const ACK_TIMEOUT_MS = 3000;
/** serve-sim's socket tags: a touch going in, and its delivery report coming back. */
const TOUCH_TAG = 0x03;
const ACK_TAG = 0x84;
/** Sets a foldable's hinge; the helper sends no report for it. */
const POSE_TAG = 0x0e;

const configSchema = z.object({ width: z.number(), height: z.number(), orientation: z.string().nullish(), hingeDegrees: z.number().optional() });

// Both the dev server (repo root) and the installed app (server folder) run beside node_modules.
const cliFile = () => path.join(process.cwd(), "node_modules", "serve-sim", "dist", "serve-sim.js");
// In the installed app execPath is Electron, which runs a plain script only with this set.
const nodeEnv = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: "1", SERVE_SIM_CONTROL: "0" });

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

function connect(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

/** Sends one touch and waits until the simulator took it, so a drag keeps its order and a refusal is reported. */
function deliver(socket: WebSocket, touch: SimulatorTouch, ack: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error) => {
      clearTimeout(timer);
      socket.off("message", onMessage);
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => done(new Error("시뮬레이터가 터치에 답하지 않아요")), ACK_TIMEOUT_MS);
    const onMessage = (data: WebSocket.RawData) => {
      const frame = Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (frame[0] !== ACK_TAG) return;
      const reply: { ack: number; ok: boolean; error?: string } = JSON.parse(frame.subarray(1).toString("utf8"));
      if (reply.ack !== ack) return;
      if (!reply.ok) console.warn("[simulator] touch refused", reply.error);
      done(reply.ok ? undefined : new Error("시뮬레이터가 터치를 받지 않았어요"));
    };
    socket.on("message", onMessage);
    socket.send(Buffer.concat([Buffer.from([TOUCH_TAG]), Buffer.from(JSON.stringify({ ...touch, ack }))]));
  });
}

export async function launchServeSim(udid: string, { folds }: { folds: boolean }): Promise<ScreenHelper> {
  const port = await freePort();
  const helper = spawnTied(process.execPath, [cliFile(), udid, "--port", String(port), "--host", "127.0.0.1", "--exit-on-simulator-shutdown"], nodeEnv());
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
  const socket = await ready()
    .then(() => connect(`ws://${base}/ws`))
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
  return {
    streamUrl: `http://${base}/stream.mjpeg`,
    touch: (touches) => {
      const sent = queue.last.then(async () => {
        for (const touch of touches) await deliver(socket, touch, (queue.ack += 1));
      });
      queue.last = sent.catch(() => undefined);
      return sent;
    },
    shape: async () => {
      await looked;
      const current = await config();
      return { rotation: rotationOf(current), width: current.width, height: current.height, ...(current.hingeDegrees === undefined ? {} : { hinge: current.hingeDegrees }) };
    },
    fold: async (degrees) => {
      await woken;
      // The named poses sweep the hinge like a hand does; a plain angle jumps.
      const pose = degrees === 0 ? "closed" : degrees === 180 ? "open" : null;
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
