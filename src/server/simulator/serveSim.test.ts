import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SimulatorHost } from "./SimulatorHost";
import { launchServeSim } from "./serveSim";

const UDID = "11111111-2222-3333-4444-555555555555";

const FAKE_HELPER = `
const http = require("node:http");
require("node:fs").writeFileSync(require("node:path").join(__dirname, "helper.pid"), String(process.pid));
const { WebSocketServer } = require(${JSON.stringify(createRequire(import.meta.url).resolve("ws"))});
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const state = { hinge: undefined, age: -4000 };
const note = (line) => require("node:fs").appendFileSync(require("node:path").join(__dirname, "helper.log"), line + "\\n");
require("node:child_process").execSync("open -ga Simulator");
const server = http.createServer((request, response) => {
  if (request.url.endsWith("/stream.mjpeg")) return response.write("frame");
  if (request.url.includes("/recording/")) note(request.method + " " + request.url.split("/recording/")[1]);
  if (request.url.includes("/recording/stop")) return response.writeHead(200, { "X-Serve-Sim-Recording": JSON.stringify({ duration: 2.5 }) }).end("movie");
  response.setHeader("Content-Type", "application/json");
  if (request.url.endsWith("/api/diagnostics")) return response.end(JSON.stringify({ sessions: [{ udid: process.argv[2], native: { capture: { last_frame_age_ms: (state.age += 5000) } } }] }));
  if (request.url.includes("/recording/start")) return response.end(JSON.stringify({ recording: true, token: "t1" }));
  response.end(JSON.stringify({ width: 10, height: 20, hingeDegrees: state.hinge }));
});
new WebSocketServer({ server }).on("connection", (socket) => {
  const pieces = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0, 1, 1]]];
  socket.send(Buffer.concat([Buffer.from([0x83]), Buffer.from(JSON.stringify({ width: 1000, height: 900, panel: "cover", hingeDegrees: 30, pieces, hardware: [{ x: 0.5, y: 0.1, angle: 0 }] }))]));
  socket.on("message", (data) => {
    if (data[0] !== 0x0e) {
      const { ack, ...body } = JSON.parse(data.subarray(1).toString("utf8"));
      note(data[0] + " " + JSON.stringify(body));
      if (ack) socket.send(Buffer.concat([Buffer.from([0x84]), Buffer.from(JSON.stringify({ ack, ok: true }))]));
      return;
    }
    const { hinge, pose } = JSON.parse(data.subarray(1).toString("utf8"));
    state.hinge = pose === "open" ? 180 : pose === "closed" ? 0 : hinge;
  });
});
server.listen(port, "127.0.0.1");
`;

const DEVICES = JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [{ udid: UDID, name: "iPhone 18 Pro", state: "Booted" }] } });

let root = "";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const helperPid = async () => Number(await readFile(path.join(root, "node_modules", "serve-sim", "dist", "helper.pid"), "utf8"));

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(os.tmpdir(), "serve-sim-")));
  const dist = path.join(root, "node_modules", "serve-sim", "dist");
  await mkdir(dist, { recursive: true });
  await writeFile(path.join(dist, "serve-sim.js"), FAKE_HELPER);
  vi.spyOn(process, "cwd").mockReturnValue(root);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  const pid = await helperPid().catch(() => null);
  if (pid !== null && alive(pid)) process.kill(pid, "SIGKILL");
  await rm(root, { recursive: true, force: true });
});

const helperLog = async () => (await readFile(path.join(root, "node_modules", "serve-sim", "dist", "helper.log"), "utf8")).trim().split("\n");

it("keeps the helper from opening the Simulator app", { timeout: 15_000 }, async () => {
  const bin = path.join(root, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "open"), `#!/bin/sh\necho "$@" > "${path.join(root, "opened")}"\n`, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  const helper = await launchServeSim(UDID, { folds: false });
  helper.stop();
  await helper.exited;
  expect(await readFile(path.join(root, "opened"), "utf8").catch(() => "not opened")).toBe("not opened");
});

it("presses, scrolls and turns the device in the helper's words", { timeout: 15_000 }, async () => {
  const helper = await launchServeSim(UDID, { folds: false });
  try {
    await helper.press({ key: "home" });
    await helper.press({ page: 12, usage: 233 });
    await helper.scroll({ x: 0.5, y: 0.25, dx: 0, dy: 0.1 });
    await helper.turn();
    await helper.turn();
    await vi.waitFor(async () => expect(await helperLog()).toHaveLength(5));
    expect(await helperLog()).toEqual([
      '4 {"button":"home"}',
      '4 {"button":"body","page":12,"usage":233,"phase":"press"}',
      '11 {"x":0.5,"y":0.25,"dx":0,"dy":0.1}',
      '7 {"orientation":"landscape_left"}',
      '7 {"orientation":"portrait_upside_down"}',
    ]);
  } finally {
    helper.stop();
    await helper.exited;
  }
});

it("writes a stopped recording into the file it is given", { timeout: 15_000 }, async () => {
  const helper = await launchServeSim(UDID, { folds: false });
  try {
    await helper.startRecording();
    const file = path.join(root, "movie.mp4");
    expect(await helper.stopRecording(file)).toBe(2.5);
    expect(await readFile(file, "utf8")).toBe("movie");
    expect((await helperLog()).at(-1)).toBe("POST stop?token=t1");
  } finally {
    helper.stop();
    await helper.exited;
  }
});

it("keeps a foldable open when a person opens it while touch is still being woken", { timeout: 15_000 }, async () => {
  const helper = await launchServeSim(UDID, { folds: true });
  try {
    await vi.waitFor(async () => expect((await helper.shape()).hinge).toBe(30), { timeout: 8000, interval: 50 });
    await helper.fold(180);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect((await helper.shape()).hinge).toBe(180);
  } finally {
    helper.stop();
    await helper.exited;
  }
});

it("tells where the folding body's screen and buttons lie on its picture", { timeout: 15_000 }, async () => {
  const helper = await launchServeSim(UDID, { folds: true });
  try {
    expect((await helper.shape()).body).toEqual({ hinge: 30, pieces: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0, 1, 1]]], buttons: [{ x: 0.5, y: 0.1, angle: 0 }] });
    expect(helper.bodyUrl).toMatch(/\/stream\.3d\.mjpeg$/);
  } finally {
    helper.stop();
    await helper.exited;
  }
});

it("tells when no picture came from the simulator for a while", { timeout: 15_000 }, async () => {
  const helper = await launchServeSim(UDID, { folds: false });
  try {
    // The fake one's last picture is 1 second old at the first look and 6 at the second.
    expect([await helper.frozen(), await helper.frozen()]).toEqual([false, true]);
  } finally {
    helper.stop();
    await helper.exited;
  }
});

it("leaves no helper process once the last viewer closed the screen", { timeout: 15_000 }, async () => {
  const host = new SimulatorHost({ keptOff: { read: async () => [], update: async () => [] }, execFile: async () => ({ stdout: DEVICES, stderr: "" }), launch: launchServeSim, repair: async () => undefined, drawBezel: async () => null, takeScenes: async () => [], idleMs: 100 });
  const view = await host.view(UDID);
  const pid = await helperPid();
  expect(alive(pid)).toBe(true);
  view.close();
  await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);
});

it.each(["SIGTERM", "SIGKILL"] as const)("leaves no helper process once the server that shows a screen ends by %s", { timeout: 30_000 }, async (signal) => {
  const source = import.meta.dirname;
  const entry = path.join(root, "server.ts");
  await writeFile(
    entry,
    `import { SimulatorHost } from ${JSON.stringify(path.join(source, "SimulatorHost.ts"))};
import { launchServeSim } from ${JSON.stringify(path.join(source, "serveSim.ts"))};
const host = new SimulatorHost({ execFile: async () => ({ stdout: ${JSON.stringify(DEVICES)}, stderr: "" }), launch: launchServeSim, repair: async () => undefined });
await host.view(${JSON.stringify(UDID)});
console.log("shown");
setInterval(() => {}, 1000);
`,
  );
  await build({
    configFile: false,
    logLevel: "silent",
    root,
    resolve: { alias: { "@": path.resolve(source, "../..") } },
    ssr: { noExternal: true },
    build: { ssr: entry, outDir: path.join(root, "out"), target: "node22", rolldownOptions: { output: { entryFileNames: "server.mjs" } } },
  });
  const server = spawn(process.execPath, [path.join(root, "out", "server.mjs")], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  try {
    await new Promise<void>((resolve, reject) => {
      server.stdout.once("data", () => resolve());
      server.once("exit", (code) => reject(new Error(`server ended early: ${code}`)));
    });
    const pid = await helperPid();
    expect(alive(pid)).toBe(true);
    server.kill(signal);
    await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);
  } finally {
    server.kill("SIGKILL");
  }
});
