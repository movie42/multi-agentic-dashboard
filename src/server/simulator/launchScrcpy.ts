import { randomInt } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { createPacketReader } from "@/common/simulator/scrcpyStream";
import type { ExecFileFn } from "@/server/shared/ports";
import type { AndroidLink } from "./AndroidHost";
import { SCRCPY_VERSION } from "./scrcpyProtocol";
import { spawnTied } from "./spawnTied";

// Both the dev server (repo root) and the installed app (server folder) run beside it.
const serverFile = () => path.join(process.cwd(), "vendor", "scrcpy", "scrcpy-server");
const DEVICE_FILE = "/data/local/tmp/sia-scrcpy-server.jar";
const ADB_PORT = 5037;
const START_TIMEOUT_MS = 30_000;
const RETRY_MS = 50;
/** The name of the video's codec, sent once before the first packet. */
const CODEC_BYTES = 4;
const USUAL_DENSITY = 420;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks the adb server for one thing; settles once it agreed. */
function ask(socket: net.Socket, request: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error) => {
      socket.off("readable", onReadable);
      socket.off("close", onClose);
      if (error) reject(error);
      else resolve();
    };
    const onReadable = () => {
      const status: Buffer | null = socket.read(4);
      if (status) done(status.toString("latin1") === "OKAY" ? undefined : new Error(`adb refused ${request}`));
    };
    const onClose = () => done(new Error(`adb closed on ${request}`));
    socket.on("readable", onReadable);
    socket.once("close", onClose);
    socket.write(`${Buffer.byteLength(request).toString(16).padStart(4, "0")}${request}`);
  });
}

/** A socket to the scrcpy server on the device. Through adb's own port, so no forwarded port can be left behind. */
async function reach(serial: string, name: string): Promise<net.Socket> {
  const socket = net.connect(Number(process.env.ANDROID_ADB_SERVER_PORT ?? ADB_PORT), "127.0.0.1");
  socket.setNoDelay(true);
  socket.on("error", (error) => console.warn("[android] socket", serial, error.message));
  try {
    await ask(socket, `host:transport:${serial}`);
    await ask(socket, `localabstract:${name}`);
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

interface Panels {
  inner: { width: number; height: number };
  cover: { width: number; height: number };
}

/** The two panels a folding device lists, as built in; null when it has one. */
export function panelsOf(displays: string): Panels | null {
  const sizes = [...displays.matchAll(/DisplayDeviceInfo\{.*?, (\d+) x (\d+),/g)].map(([, width, height]) => ({ width: Number(width), height: Number(height) }));
  const [inner, cover] = sizes.toSorted((a, b) => b.width * b.height - a.width * a.height);
  return inner && cover ? { inner, cover } : null;
}

export async function launchScrcpy(execFile: ExecFileFn, adb: string, serial: string): Promise<AndroidLink> {
  const run = async (...args: string[]) => (await execFile(adb, ["-s", serial, ...args], { timeout: 20_000 })).stdout;
  await run("push", serverFile(), DEVICE_FILE);
  const [density, sensors] = await Promise.all([run("shell", "wm density"), run("emu", "sensor", "status").catch(() => "")]);
  const hinged = sensors.includes("hinge-angle0: enabled");
  const [panels, hinge] = hinged ? await Promise.all([run("shell", "dumpsys display | grep DisplayDeviceInfo").then(panelsOf), run("emu", "sensor", "get", "hinge-angle0")]) : [null, ""];

  const id = randomInt(0x7fffffff).toString(16).padStart(8, "0");
  const options = [`scid=${id}`, "log_level=warn", "audio=false", "tunnel_forward=true", "clipboard_autosync=false", "send_device_meta=false", "send_dummy_byte=false"];
  const server = spawnTied(adb, ["-s", serial, "shell", `CLASSPATH=${DEVICE_FILE}`, "app_process", "/", "com.genymobile.scrcpy.Server", SCRCPY_VERSION, ...options], process.env);
  server.stderr.on("data", (chunk: Buffer) => console.warn("[android]", chunk.toString("utf8").trim()));
  const ended = new AbortController();
  void server.exited.then(() => ended.abort());

  const deadline = Date.now() + START_TIMEOUT_MS;
  const open = async (): Promise<net.Socket> => {
    if (ended.signal.aborted || Date.now() > deadline) throw new Error("에뮬레이터 화면을 켜지 못했어요");
    // Refused until the server on the device listens.
    const socket = await reach(serial, `scrcpy_${id}`).catch(() => null);
    if (socket) return socket;
    await wait(RETRY_MS);
    return open();
  };
  try {
    // The first one is the video, the second takes the input.
    const video = await open();
    const control = await open();
    const stop = () => {
      video.destroy();
      control.destroy();
      server.stop();
    };
    video.once("close", stop);
    control.once("close", stop);
    // What it tells back, such as the clipboard.
    control.resume();
    return {
      onPacket: (take) => {
        const read = createPacketReader();
        const header = { left: CODEC_BYTES };
        video.on("data", (chunk: Buffer) => {
          const rest = chunk.subarray(Math.min(header.left, chunk.length));
          header.left -= chunk.length - rest.length;
          read(rest).forEach(take);
        });
      },
      write: (message) => void control.write(message),
      density: Number(/(\d+)\s*$/.exec(density.trim())?.[1] ?? USUAL_DENSITY),
      fold: panels ? { hinge: Math.round(Number(/= (-?[\d.]+)/.exec(hinge)?.[1] ?? 180)), panels } : null,
      stop,
      exited: server.exited,
    };
  } catch (error) {
    server.stop();
    throw error;
  }
}
