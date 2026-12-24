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
const state = { hinge: undefined };
const server = http.createServer((request, response) => {
  if (request.url.endsWith("/stream.mjpeg")) return response.write("frame");
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ width: 10, height: 20, hingeDegrees: state.hinge }));
});
new WebSocketServer({ server }).on("connection", (socket) => {
  socket.on("message", (data) => {
    if (data[0] !== 0x0e) return;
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
  const pid = await helperPid().catch(() => null);
  if (pid !== null && alive(pid)) process.kill(pid, "SIGKILL");
  await rm(root, { recursive: true, force: true });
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

it("leaves no helper process once the last viewer closed the screen", { timeout: 15_000 }, async () => {
  const host = new SimulatorHost({ execFile: async () => ({ stdout: DEVICES, stderr: "" }), launch: launchServeSim, repair: async () => undefined, drawBezel: async () => null, idleMs: 100 });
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
