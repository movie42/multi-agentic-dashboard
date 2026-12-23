import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { launchServeSim } from "./serveSim";

const UDID = "11111111-2222-3333-4444-555555555555";

const FAKE_HELPER = `
const http = require("node:http");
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

let root = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "serve-sim-"));
  const dist = path.join(root, "node_modules", "serve-sim", "dist");
  await mkdir(dist, { recursive: true });
  await writeFile(path.join(dist, "serve-sim.js"), FAKE_HELPER);
  vi.spyOn(process, "cwd").mockReturnValue(root);
});

afterEach(async () => {
  vi.restoreAllMocks();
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
