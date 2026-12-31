import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AskThread } from "@/common/intentDiff/types";
import type { SketchItem } from "@/common/sketch/types";
import { devicesOn, SimulatorAgentPanel } from "./SimulatorAgentPanel";
import { typePrompt } from "../../../../../test/typePrompt";

const GALAXY = "android:Galaxy";
const AGENT = `/api/simulators/${GALAXY}/agent`;
const server = { booted: true, threads: [] as AskThread[], asked: [] as unknown[] };

const thread = (answer: string | null): AskThread => ({
  id: "t1",
  worktreePath: "/data/galaxy",
  anchor: null,
  label: "Galaxy",
  target: { kind: "fresh", reason: "chosen" },
  sessionId: "s",
  cwd: "/data/galaxy",
  turns: [{ question: "배터리 화면 열어 줘", answer, error: null, askedAt: 1, answeredAt: null }],
  createdAt: 1,
  updatedAt: 1,
});

const lines = (...events: unknown[]) => new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(""));

beforeEach(() => {
  Object.assign(server, { booted: true, threads: [], asked: [] });
  sessionStorage.clear();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === "/api/simulators") return Response.json({ ok: true, simulators: [{ udid: GALAXY, name: "Galaxy", os: "Android 16", booted: server.booted, touchBlocked: false, keptOff: false }] });
    if (url.endsWith("/capture")) return Response.json({ ok: true, path: "/data/now.jpg" });
    if (url === AGENT && init?.method === "POST") {
      server.asked.push(JSON.parse(String(init.body)));
      return lines({ type: "thread", thread: thread(null) }, { type: "tool", label: "누르는 중" }, { type: "done", thread: thread("100%예요") });
    }
    if (url.startsWith(`${AGENT}?`)) return Response.json({ ok: true, threads: server.threads });
    throw new Error(`unexpected ${url}`);
  });
});

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SimulatorAgentPanel udid={GALAXY} name="Galaxy" sessions={[]} onClose={() => undefined} />
    </QueryClientProvider>,
  );

describe("SimulatorAgentPanel", () => {
  it("asks the device's own agent with the screen it shows now, and shows the answer", async () => {
    open();
    await screen.findByText("Galaxy 화면");
    typePrompt(screen.getByLabelText("에이전트에게 묻기"), "배터리 화면 열어 줘{Enter}");
    expect(await screen.findByText("100%예요")).toBeTruthy();
    expect(server.asked).toMatchObject([{ question: "지금 보던 화면에서 붙인 것:\n- Galaxy 화면 캡처: /data/now.jpg\n\n배터리 화면 열어 줘" }]);
  });

  it("offers nothing that needs a folder of code", async () => {
    open();
    await screen.findByText("Galaxy 화면");
    expect(screen.queryByRole("button", { name: "리뷰해 줘" })).toBeNull();
    expect(screen.queryByRole("option", { name: "새 세션 시작" })).toBeNull();
  });

  it("attaches no screen while the device is off", async () => {
    server.booted = false;
    open();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/simulators", expect.anything()));
    typePrompt(screen.getByLabelText("에이전트에게 묻기"), "켜 줘{Enter}");
    await waitFor(() => expect(server.asked).toMatchObject([{ question: "켜 줘" }]));
  });

  it("reads an answer that came while the panel was closed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sessionStorage.setItem(`agent-panel-tabs:device:${GALAXY}`, JSON.stringify({ tabs: [{ id: "a", target: { kind: "ask", threadId: "t1" }, attachments: [] }], activeId: "a" }));
    server.threads = [thread(null)];
    open();
    await screen.findByText(/답을 기다리는 중이에요/);
    server.threads = [thread("다 봤어요")];
    await vi.advanceTimersByTimeAsync(3500);
    expect(await screen.findByText("다 봤어요")).toBeTruthy();
    vi.useRealTimers();
  });
});

describe("devicesOn", () => {
  it("lists each device once, with every session its cards are joined to", () => {
    const card = (id: string, udid: string): SketchItem => ({ kind: "simulator", id, x: 0, y: 0, w: 10, h: 10, color: "ink", device: { udid, name: udid } });
    const arrow: SketchItem = { kind: "arrow", id: "x", points: [[0, 0], [1, 1]], color: "ink", from: "two", to: "session" } as unknown as SketchItem;
    expect(devicesOn([card("one", "A"), card("two", "A"), card("three", "B"), arrow])).toEqual([
      { udid: "A", name: "A", joined: ["session"] },
      { udid: "B", name: "B", joined: [] },
    ]);
  });
});
