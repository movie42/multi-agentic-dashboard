import { beforeEach, describe, expect, it, vi } from "vitest";
import { services } from "@/server/container";
import { createApp } from "../app";
import * as simulatorAgent from "./simulatorAgent";

const GALAXY = "android:Galaxy";
const askRunner = vi.hoisted(() => ({ prepareNewThread: vi.fn(), prepareFollowUp: vi.fn(), run: vi.fn() }));
const askStore = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
const input = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("@/server/container", async () => {
  const { createDeviceAgent } = await vi.importActual<typeof import("@/server/simulator/deviceAgent")>("@/server/simulator/deviceAgent");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const root = mkdtempSync(`${tmpdir()}/device-agent-`);
  const deviceAgent = createDeviceAgent({ input: () => input } as never, root);
  return { services: () => ({ askRunner, askStore, deviceAgent }) };
});

const app = createApp([
  { method: "GET", path: "/api/simulators/:id/agent", handler: simulatorAgent.GET },
  { method: "POST", path: "/api/simulators/:id/agent", handler: simulatorAgent.POST },
  { method: "GET", path: "/api/simulators/:id/agent/tools", handler: simulatorAgent.NO_STREAM },
  { method: "POST", path: "/api/simulators/:id/agent/tools", handler: simulatorAgent.TOOLS },
]);
const call = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(`http://127.0.0.1:3100/api/simulators/${encodeURIComponent(GALAXY)}/agent${path}`, { ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }), headers: { host: "127.0.0.1:3100", ...headers } });

beforeEach(() => {
  vi.clearAllMocks();
  input.list.mockResolvedValue([{ udid: GALAXY, name: "Galaxy", os: "Android 16", booted: true, touchBlocked: false, keptOff: false }]);
  askRunner.prepareNewThread.mockResolvedValue({});
  askRunner.prepareFollowUp.mockReturnValue({});
  askRunner.run.mockImplementation(async (_prepared, emit) => emit({ type: "text", text: "봤어요" }));
});

describe("simulator agent routes", () => {
  it("asks in the device's own folder, with that device's tools on this server", async () => {
    const answer = await call("", { question: "뭐가 보여?", worktreePath: "/somewhere/else" });
    expect(await answer.text()).toBe('{"type":"text","text":"봤어요"}\n');
    const [thread, setup] = askRunner.prepareNewThread.mock.calls[0] ?? [];
    expect(thread).toMatchObject({ worktreePath: await services().deviceAgent.folder(GALAXY), question: "뭐가 보여?", anchor: null });
    expect(setup.args.join(" ")).toContain("http://127.0.0.1:3100/api/simulators/android%3AGalaxy/agent/tools");
    expect(setup.args.join(" ")).not.toMatch(/Bash|Edit|Write/);
    expect(setup.args.join(" ")).toContain("--permission-mode dontAsk");
  });

  it("goes on only with a conversation about the same device", async () => {
    askStore.get.mockResolvedValue({ id: "t", worktreePath: await services().deviceAgent.folder("android:Other") });
    expect((await call("", { question: "이어서", threadId: "t" })).status).toBe(400);
    askStore.get.mockResolvedValue({ id: "t", worktreePath: await services().deviceAgent.folder(GALAXY) });
    expect((await call("", { question: "이어서", threadId: "t" })).status).toBe(200);
    expect(askRunner.prepareFollowUp).toHaveBeenCalledTimes(1);
  });

  it("lets one answer at a time work a device, and the next one after it", async () => {
    const finish = vi.fn<() => void>();
    askRunner.run.mockImplementationOnce(() => new Promise<void>((resolve) => finish.mockImplementation(resolve)));
    const first = await call("", { question: "하나" });
    expect((await call("", { question: "둘" })).status).toBe(409);
    finish();
    await first.text();
    expect((await call("", { question: "셋" })).status).toBe(200);
  });

  it("refuses a device that is gone, an empty question and another site", async () => {
    expect((await call("", { question: " " })).status).toBe(400);
    expect((await call("", { question: "?" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await call("/tools", { id: 1, method: "tools/list" }, { origin: "https://evil.example" })).status).toBe(403);
    input.list.mockResolvedValue([]);
    expect((await call("", { question: "?" })).status).toBe(404);
  });

  it("speaks MCP: tools as an answer, nothing for a notification, no stream", async () => {
    expect((await (await call("/tools", { jsonrpc: "2.0", id: 1, method: "tools/list" })).json()).result.tools.length).toBeGreaterThan(5);
    expect((await call("/tools", { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    expect((await call("/tools")).status).toBe(405);
  });
});
