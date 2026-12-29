import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { WorktreeSummary } from "@/common/board/types";
import type { SketchItem } from "@/common/sketch/types";
import { agentCard } from "../../../../../test/fixtures";
import { ProjectCanvas } from "./ProjectCanvas";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const KEY = "agent-control:canvas::all";
const HEAD = 48;
const PAD = 28;

const worktree = (path: string, repo: string): WorktreeSummary => ({
  worktreeId: path,
  repo,
  name: path.split("/").pop() ?? path,
  branch: null,
  path,
  projectPath: `/p/${repo}`,
  isMain: false,
  parentWorktreeId: null,
  unread: false,
  lastActivityAt: null,
  flowTasks: [],
  otherFlowTasks: [],
  pullRequest: { kind: "none" },
  jira: { kind: "not-applicable" },
  featureId: null,
});

const rectOf = (selector: string): Box => {
  const box = document.querySelector(selector)!;
  return { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")), w: Number(box.getAttribute("width")), h: Number(box.getAttribute("height")) };
};
const project = (repo: string) => rectOf(`[data-project="${repo}"]`);
const cluster = (path: string) => rectOf(`[data-cluster="wt:${path}"] > rect`);
const section = (id = "sec") => rectOf(`[data-sketch="${id}"] rect`);

const client = (point: { x: number; y: number }) => {
  const view = document.querySelector("g[transform^='translate']")!.getAttribute("transform")!;
  const [x, y, zoom] = (view.match(/-?[\d.]+/g) ?? []).map(Number);
  return { clientX: point.x * (zoom ?? 1) + (x ?? 0), clientY: point.y * (zoom ?? 1) + (y ?? 0) };
};

const wraps = (frame: Box, inner: Box, pad = PAD, head = HEAD) =>
  frame.x <= inner.x - pad && frame.y <= inner.y - head && frame.x + frame.w >= inner.x + inner.w + pad && frame.y + frame.h >= inner.y + inner.h + pad;
const apart = (a: Box, b: Box) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;

const press = (id: string) => {
  const box = section(id);
  const at = client({ x: box.x + 4, y: box.y + 4 });
  const group = document.querySelector(`[data-sketch="${id}"]`)!;
  fireEvent.pointerDown(group, { button: 0, pointerId: 2, ...at });
  fireEvent.pointerUp(group, { button: 0, pointerId: 2, ...at });
};

const resizing = (id: string, by: { x: number; y: number }) => {
  press(id);
  const box = section(id);
  const end = { x: box.x + box.w, y: box.y + box.h };
  const to = client({ x: end.x + by.x, y: end.y + by.y });
  const corner = document.querySelector('[aria-label="크기 조절"]')!;
  fireEvent.pointerDown(corner, { button: 0, pointerId: 3, ...client(end) });
  fireEvent.pointerMove(corner, { button: 0, pointerId: 3, ...to });
  return () => fireEvent.pointerUp(corner, { button: 0, pointerId: 3, ...to });
};

const dragging = (id: string, by: { x: number; y: number }) => {
  const box = section(id);
  const from = { x: box.x + 4, y: box.y + 4 };
  const to = client({ x: from.x + by.x, y: from.y + by.y });
  const group = document.querySelector(`[data-sketch="${id}"]`)!;
  fireEvent.pointerDown(group, { button: 0, pointerId: 4, ...client(from) });
  fireEvent.pointerMove(group, { button: 0, pointerId: 4, ...to });
  return () => fireEvent.pointerUp(group, { button: 0, pointerId: 4, ...to });
};

const boxed = (id: string, box: Box, more: Partial<Extract<SketchItem, { kind: "section" }>> = {}): SketchItem => ({ kind: "section", id, color: "gray", title: "섹션", ...box, ...more });

const server: { items: SketchItem[] } = { items: [] };
const board: { sias: ReturnType<typeof agentCard>[] } = { sias: [] };
const onMoveSia = vi.fn();
const onAction = vi.fn(async () => {});
const siaIn = (repo: string, bot: string) =>
  agentCard({
    id: bot,
    repo,
    worktreeId: "",
    title: bot,
    orchestration: { conductor: { scope: { kind: "app", root: "/p", paths: [], projects: [] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot }, parentId: null, links: [] },
  });

const open = async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (!String(input).startsWith("/api/sketches")) return new Response(JSON.stringify({ ok: false, error: "none" }), { status: 500 });
    if (init?.method === "PUT") server.items = JSON.parse(String(init.body)).items;
    return new Response(JSON.stringify({ ok: true, items: server.items }));
  });
  const agents = [
    agentCard({ id: "a", repo: "shop", worktreeId: "/p/shop-a", title: "A" }),
    agentCard({ id: "b", repo: "shop", worktreeId: "/p/shop-b", title: "B" }),
    agentCard({ id: "w", repo: "web", worktreeId: "/p/web", title: "W" }),
    ...board.sias,
  ];
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProjectCanvas
        scope={{ kind: "all" }}
        worktrees={[worktree("/p/shop-a", "shop"), worktree("/p/shop-b", "shop"), worktree("/p/web", "web")]}
        repos={["shop", "web"]}
        agents={agents}
        everyAgent={agents}
        onOpenElsewhere={() => {}}
        modeOf={() => "personal"}
        now={0}
        header={null}
        renderCard={() => null}
        onAction={onAction}
        onOpenWorktree={() => {}}
        onMoveSia={onMoveSia}
        renderPanel={({ tabs, activeId }) => {
          const tab = tabs.find(({ id }) => id === activeId);
          return (
            <>
              <p data-panel>{tab?.label}</p>
              {tab?.content}
            </>
          );
        }}
      />
    </QueryClientProvider>,
  );
  await act(async () => {});
};

const reopen = async () => {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
  cleanup();
  await open();
};

const start = async (items: (frames: { shop: Box; a: Box }) => SketchItem[]) => {
  localStorage.setItem(KEY, JSON.stringify({ positions: {}, viewport: { x: 0, y: 0, zoom: 1 } }));
  server.items = [];
  await open();
  server.items = items({ shop: project("shop"), a: cluster("/p/shop-a") });
  cleanup();
  await open();
};

const inProject = ({ shop }: { shop: Box }) => [boxed("sec", { x: shop.x + shop.w - 60, y: shop.y + 100, w: 200, h: 150 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })];
const underWorktrees = ({ shop }: { shop: Box }) => [boxed("sec", { x: shop.x + 28, y: shop.y + shop.h + 28, w: 200, h: 150 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })];
const inWorktree = ({ a }: { a: Box }) => [boxed("sec", { x: a.x + 40, y: a.y + 90, w: 150, h: 100 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y } })];
const aroundWorktree = ({ a }: { a: Box }) => [boxed("sec", { x: a.x - 20, y: a.y - 40, w: a.w + 40, h: a.h + 60 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y }, holds: ["wt:/p/shop-a"] })];
const aroundProject = ({ shop }: { shop: Box }) => [boxed("sec", { x: shop.x - 40, y: shop.y - 60, w: shop.w + 80, h: shop.h + 100 }, { parent: { id: "project:shop", x: shop.x, y: shop.y }, holds: ["project:shop"] })];

describe("a simulator a session put on the canvas", () => {
  it("lands beside that session, clear of every project, and moves nothing", async () => {
    const phone: SketchItem = { kind: "simulator", id: "sim", x: 0, y: 0, w: 320, h: 720, color: "ink", device: null, beside: "a" };
    const blocker: SketchItem = { kind: "note", id: "memo", x: -4000, y: 0, w: 200, h: 160, color: "yellow", text: "" };
    server.items = [phone, blocker];
    await open();
    await vi.waitFor(() => expect(server.items.find(({ id }) => id === "sim")).not.toHaveProperty("beside"), { timeout: 3000 });
    const [placed, memo] = server.items;
    if (placed?.kind !== "simulator") throw new Error("no simulator");
    expect(memo).toEqual(blocker);
    [project("shop"), project("web")].forEach((frame) => expect(apart(placed, frame)).toBe(true));
  });
});

describe("a simulator's line on the canvas", () => {
  const phone: SketchItem = { kind: "simulator", id: "sim", x: -4000, y: 0, w: 320, h: 720, color: "ink", device: { udid: "u", name: "iPhone Duo" } };
  const line = (to: string): SketchItem => ({ kind: "arrow", id: "r", x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "sim", to });
  const joinedTo = () => server.items.flatMap((item) => (item.kind === "arrow" ? [item.to] : []));
  const middle = (selector: string) => {
    const box = rectOf(selector);
    return client({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
  };
  const under = (selector: string) => Object.assign(document, { elementFromPoint: () => document.querySelector(selector) });

  beforeAll(() => {
    Element.prototype.setPointerCapture = () => {};
  });
  afterEach(() => {
    cleanup();
    localStorage.removeItem(KEY);
    Reflect.deleteProperty(document, "elementFromPoint");
  });

  it("goes to another session when its end is dropped there", async () => {
    server.items = [phone, line("a")];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "맡김 · 화면 코멘트" }));
    under('[data-node="b"]');
    fireEvent.pointerDown(document.querySelector('[data-end="to"]')!, { button: 0, pointerId: 5 });
    fireEvent.pointerUp(document.querySelector("svg.touch-none")!, { button: 0, pointerId: 5, ...middle('[data-node="b"]') });
    await vi.waitFor(() => expect(joinedTo()).toEqual(["b"]), { timeout: 2000 });
  });

  it("is made by the arrow tool in place of the line before, and is picked right away", async () => {
    server.items = [phone, line("a")];
    await open();
    fireEvent.keyDown(window, { code: "KeyA", key: "a" });
    const capture = document.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, pointerId: 6, ...client({ x: -3900, y: 100 }) });
    fireEvent.pointerMove(capture, { pointerId: 6, ...middle('[data-node="w"]') });
    fireEvent.pointerUp(capture, { pointerId: 6, ...middle('[data-node="w"]') });
    expect(document.querySelectorAll("[data-end]")).toHaveLength(2);
    await vi.waitFor(() => expect(joinedTo()).toEqual(["w"]), { timeout: 2000 });
  });

  it("hands the work written on it to the session, and keeps it on the line", async () => {
    server.items = [phone, line("a")];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "맡김 · 화면 코멘트" }));
    fireEvent.change(screen.getByPlaceholderText("무엇을 맡길까요?"), { target: { value: "로그인 화면 고치기" } });
    fireEvent.click(screen.getByRole("button", { name: "맡기기" }));
    await vi.waitFor(() => expect(server.items).toContainEqual(expect.objectContaining({ id: "r", prompt: "로그인 화면 고치기" })), { timeout: 2000 });
    expect(onAction).toHaveBeenCalledWith({ type: "send-prompt", terminalHandle: "a", text: expect.stringContaining("로그인 화면 고치기") });
  });

  it("is cut with Delete once picked", async () => {
    server.items = [phone, line("a")];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "맡김 · 화면 코멘트" }));
    fireEvent.keyDown(window, { key: "Delete" });
    await vi.waitFor(() => expect(joinedTo()).toEqual([]), { timeout: 2000 });
  });
});

describe("a line between two sessions", () => {
  const link = (id: string, kind: "delegate" | "next") => ({ id, kind, from: "from", to: "b", prompt: null, trips: 0, paused: false, createdAt: 0 });
  afterEach(() => {
    cleanup();
    localStorage.removeItem(KEY);
    board.sias = [];
    onAction.mockClear();
  });

  it.each(["Delete", "Backspace"])("is cut with %s once picked, and the other line of the same two boxes is picked next", async (key) => {
    server.items = [];
    board.sias = [agentCard({ id: "from", repo: "shop", worktreeId: "/p/shop-a", title: "From", orchestration: { conductor: null, parentId: null, links: [link("l1", "delegate"), link("l2", "next")] } })];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "맡김" }));
    await act(async () => void fireEvent.keyDown(document.body, { key }));
    expect(onAction).toHaveBeenLastCalledWith({ type: "unlink-sessions", linkId: "l1" });
    await act(async () => void fireEvent.keyDown(document.body, { key }));
    expect(onAction).toHaveBeenLastCalledWith({ type: "unlink-sessions", linkId: "l2" });
  });
});

describe("arrows drawn between agents", () => {
  const shape = (id: string, x: number, sessionId: string | null): SketchItem => ({ kind: "agent", id, x, y: 0, w: 200, h: 140, color: "ink", shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId });
  const draw = (from: { x: number; y: number }, to: { clientX: number; clientY: number }) => {
    fireEvent.keyDown(window, { code: "KeyA", key: "a" });
    const capture = document.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, pointerId: 6, ...client(from) });
    fireEvent.pointerMove(capture, { pointerId: 6, ...to });
    fireEvent.pointerUp(capture, { pointerId: 6, ...to });
  };
  afterEach(() => {
    cleanup();
    localStorage.removeItem(KEY);
  });

  it("make a 끝나면 line between two agent shapes, picked right away", async () => {
    server.items = [shape("one", -4000, null), shape("two", -3000, null)];
    await open();
    draw({ x: -3900, y: 70 }, client({ x: -2900, y: 70 }));
    expect(screen.getByRole("button", { name: "끝나면" })).toBeTruthy();
    expect(screen.getByText(/마지막 답을 뒤 에이전트에게 넘겨요/)).toBeTruthy();
    await vi.waitFor(() => expect(server.items.at(-1)).toMatchObject({ kind: "arrow", from: "one", to: "two" }), { timeout: 2000 });
  });

  it("ask which kind of line to make when one end is a session box, as between two session boxes", async () => {
    server.items = [shape("one", -4000, "a")];
    await open();
    const b = rectOf('[data-node="b"]');
    draw({ x: -3900, y: 70 }, client({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
    fireEvent.click(screen.getByRole("button", { name: /끝나면 보고/ }));
    fireEvent.click(screen.getByRole("button", { name: "잇기" }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ type: "connect-sessions", from: "a", to: "b", kind: "report" }));
    expect(server.items).toHaveLength(1);
  });

  const flow = (id: string, from: string, to: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from, to });
  const arrows = () => server.items.flatMap((item) => (item.kind === "arrow" ? [item.id] : []));
  const dropEnd = async (selector: string) => {
    Object.assign(document, { elementFromPoint: () => document.querySelector(selector) });
    fireEvent.pointerDown(document.querySelector('[data-end="to"]')!, { button: 0, pointerId: 5 });
    await act(async () => void fireEvent.pointerUp(document.querySelector("svg.touch-none")!, { button: 0, pointerId: 5, clientX: 0, clientY: 0 }));
    Reflect.deleteProperty(document, "elementFromPoint");
  };

  it("ask for the kind when their end is dropped on a session box, and give way to the line made there", async () => {
    server.items = [shape("one", -4000, "a"), shape("two", -3000, null), flow("f", "one", "two")];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "끝나면" }));
    await dropEnd('[data-node="b"]');
    fireEvent.click(screen.getByRole("button", { name: /끝나면 보고/ }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "잇기" })));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ type: "connect-sessions", from: "a", to: "b", kind: "report" }));
    await vi.waitFor(() => expect(arrows()).toEqual([]), { timeout: 2000 });
  });

  it("leave one line when their end is dropped on a shape they already reach", async () => {
    server.items = [shape("one", -4000, null), shape("two", -3000, null), shape("three", -2000, null), { ...flow("f", "one", "two"), label: "둘" } as SketchItem, { ...flow("g", "one", "three"), label: "셋" } as SketchItem];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "끝나면 · 셋" }));
    await dropEnd('[data-sketch="two"]');
    await vi.waitFor(() => expect(arrows()).toEqual(["f"]), { timeout: 2000 });
  });

  it("pin a simulator's line to the side of the same shape it is dropped on", async () => {
    server.items = [{ kind: "simulator", id: "sim", x: -5000, y: 0, w: 320, h: 720, color: "ink", device: { udid: "u", name: "iPhone Duo" } }, shape("one", -4000, "a"), flow("r", "sim", "one")];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "맡김 · 화면 코멘트" }));
    await dropEnd('[data-sketch="one"]');
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) ?? "{}").ends).toMatchObject({ r: { to: expect.any(String) } }), { timeout: 2000 });
  });
});

describe("the agent of a simulator", () => {
  it("opens in the side panel from the card, and its tab goes with the card", async () => {
    const phone: SketchItem = { kind: "simulator", id: "sim", x: -900, y: 0, w: 320, h: 720, color: "ink", device: { udid: "android:Galaxy", name: "Galaxy" } };
    server.items = [phone];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "에이전트" }));
    const panel = () => document.querySelector("[data-panel]")?.textContent;
    expect(panel()).toBe("Galaxy");
    cleanup();
    server.items = [];
    await open();
    expect(panel()).not.toBe("Galaxy");
  });
});

describe("sections in a frame", () => {
  beforeAll(() => {
    Element.prototype.setPointerCapture = () => {};
  });
  afterEach(() => {
    cleanup();
    localStorage.removeItem(KEY);
    board.sias = [];
    onMoveSia.mockClear();
  });

  it("wraps a project's section while it grows, once it is dropped, and after the canvas opens again", async () => {
    await start(inProject);
    const drop = resizing("sec", { x: 700, y: 900 });
    expect(wraps(project("shop"), section())).toBe(true);
    drop();
    expect(wraps(project("shop"), section())).toBe(true);
    expect(apart(project("shop"), project("web"))).toBe(true);
    const before = { section: section(), shop: project("shop") };
    await reopen();
    expect({ section: section(), shop: project("shop") }).toEqual(before);
  });

  it("shrinks the project along with its section, during the drag too", async () => {
    await start(underWorktrees);
    resizing("sec", { x: 1400, y: 900 })();
    const wide = project("shop");
    const drop = resizing("sec", { x: -1200, y: -600 });
    const during = project("shop");
    expect(during.w).toBeLessThan(wide.w);
    expect(during.h).toBeLessThan(wide.h);
    expect(wraps(during, section())).toBe(true);
    drop();
    expect(project("shop")).toEqual(during);
  });

  it("stops a section at its project's title and left padding, so the project never moves along with it", async () => {
    await start(underWorktrees);
    const shop = project("shop");
    const drop = dragging("sec", { x: -60, y: shop.y - 20 - section().y });
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
    expect(section()).toMatchObject({ x: shop.x + 28, y: shop.y + 48 });
    drop();
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
    expect(wraps(project("shop"), section())).toBe(true);
    const after = { section: section(), shop: project("shop") };
    await reopen();
    expect({ section: section(), shop: project("shop") }).toEqual(after);
  });

  it("keeps the project's title still while a section that reached past its worktrees is dragged away from it", async () => {
    await start(({ shop }) => [boxed("sec", { x: shop.x - 200, y: shop.y - 300, w: 180, h: 120 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
    const shop = project("shop");
    const drop = dragging("sec", { x: 60, y: 120 });
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
    drop();
    expect(wraps(project("shop"), section())).toBe(true);
  });

  it("stops a section brought in from the empty canvas under the project's title too", async () => {
    await start(({ shop }) => [boxed("sec", { x: shop.x + 60, y: shop.y - 400, w: 200, h: 150 })]);
    const shop = project("shop");
    const drop = dragging("sec", { x: 0, y: 340 });
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
    expect(section().y).toBe(shop.y + 48);
    drop();
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
    expect(wraps(project("shop"), section())).toBe(true);
  });

  it("lets go of a worktree it no longer covers once made smaller, without going into that worktree", async () => {
    await start(aroundWorktree);
    const shop = project("shop");
    resizing("sec", { x: -200, y: 0 })();
    await reopen();
    expect(server.items).toMatchObject([{ id: "sec", parent: { id: "project:shop" }, holds: [] }]);
    expect(apart(section(), cluster("/p/shop-a"))).toBe(true);
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
  });

  it("clears a section dropped on a worktree off it, as a dropped worktree is, neither holding nor moving the worktree", async () => {
    await start(({ shop, a }) => [boxed("sec", { x: a.x, y: shop.y + shop.h + 28, w: a.w + 60, h: a.h + 60 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
    const a = cluster("/p/shop-a");
    const b = cluster("/p/shop-b");
    dragging("sec", { x: 10, y: a.y - 20 - section().y })();
    expect(cluster("/p/shop-a")).toEqual(a);
    expect(cluster("/p/shop-b")).toEqual(b);
    expect(apart(section(), a)).toBe(true);
    expect(apart(section(), b)).toBe(true);
    expect(wraps(project("shop"), section())).toBe(true);
    await reopen();
    expect(server.items).toMatchObject([{ id: "sec", parent: { id: "project:shop" } }]);
    expect(server.items.flatMap((item) => (item.kind === "section" ? (item.holds ?? []) : []))).toEqual([]);
  });

  it.each([
    [0, 60],
    [0, 120],
    [0, 200],
    [60, 100],
  ])("never throws a section holding the top worktree farther than back to where it was when it is dropped %i, %i onto the one below", async (x, y) => {
    await start(aroundWorktree);
    const before = { section: section(), a: cluster("/p/shop-a"), b: cluster("/p/shop-b"), shop: project("shop") };
    dragging("sec", { x, y })();
    const bounced = Math.hypot(section().x - before.section.x - x, section().y - before.section.y - y);
    expect(bounced).toBeLessThanOrEqual(Math.hypot(x, y) + 0.5);
    expect(cluster("/p/shop-b")).toEqual(before.b);
    expect(apart(section(), cluster("/p/shop-b"))).toBe(true);
    expect({ x: cluster("/p/shop-a").x - section().x, y: cluster("/p/shop-a").y - section().y }).toEqual({ x: before.a.x - before.section.x, y: before.a.y - before.section.y });
    expect(project("shop")).toMatchObject({ x: before.shop.x, y: before.shop.y });
  });

  it("sends a worktree and a section of the same size dropped at the same spot to the same place", async () => {
    const by = { x: 0, y: -120 };
    await start(underWorktrees);
    const b = cluster("/p/shop-b");
    const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-b"]')!;
    fireEvent.pointerDown(header, { button: 0, pointerId: 6, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    fireEvent.pointerUp(header, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    const worktree = { x: cluster("/p/shop-b").x - b.x, y: cluster("/p/shop-b").y - b.y };
    await start(({ shop }) => [boxed("sec", { x: b.x, y: b.y + b.h + 56, w: b.w, h: b.h }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
    const before = section();
    dragging("sec", by)();
    expect({ x: section().x - before.x, y: section().y - before.y }).toEqual(worktree);
  });

  it("keeps the section and the worktree already in it still when another worktree is dropped onto that one, and moves only the dropped one off", async () => {
    await start(({ a }) => [boxed("sec", { x: a.x - 20, y: a.y - 40, w: a.w + 700, h: a.h + 60 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y }, holds: ["wt:/p/shop-a"] })]);
    const before = { section: section(), a: cluster("/p/shop-a") };
    const b = cluster("/p/shop-b");
    const by = { x: before.a.x + 200 - b.x, y: before.a.y + 10 - b.y };
    const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-b"]')!;
    fireEvent.pointerDown(header, { button: 0, pointerId: 6, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    fireEvent.pointerUp(header, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    expect(cluster("/p/shop-a")).toEqual(before.a);
    expect({ x: section().x, y: section().y }).toEqual({ x: before.section.x, y: before.section.y });
    expect(apart(cluster("/p/shop-a"), cluster("/p/shop-b"))).toBe(true);
    expect(wraps(section(), cluster("/p/shop-b"), 0, 0)).toBe(true);
    expect(wraps(project("shop"), section())).toBe(true);
  });

  const dragSession = (id: string, by: { x: number; y: number }) => {
    const card = document.querySelector(`[data-node="${id}"]`)!;
    fireEvent.pointerDown(card, { button: 0, pointerId: 6, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(card, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    fireEvent.pointerUp(card, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
  };

  it.each([
    ["another project", "w"],
    ["the project it reaches over", "a"],
  ])("leaves a section that already reached over a project where it is when a session of %s is dragged", async (_, session) => {
    await start(({ shop }) => [boxed("sec", { x: shop.x + 20, y: shop.y + shop.h - 40, w: 300, h: 200 })]);
    const before = section();
    dragSession(session, { x: 20, y: 0 });
    expect(section()).toEqual(before);
  });

  it("moves a newly drawn section off the worktree it reaches over, leaving every frame where it was", async () => {
    await start(() => []);
    const before = { shop: project("shop"), web: project("web"), a: cluster("/p/shop-a"), b: cluster("/p/shop-b") };
    fireEvent.click([...document.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === "섹션")!);
    const layer = document.querySelector("[data-sketch-capture]")!;
    const from = client({ x: before.shop.x - 120, y: before.a.y + 40 });
    const to = client({ x: before.a.x + 150, y: before.a.y + before.a.h + 10 });
    fireEvent.pointerDown(layer, { button: 0, pointerId: 9, ...from });
    fireEvent.pointerMove(layer, { button: 0, pointerId: 9, ...to });
    fireEvent.pointerUp(layer, { button: 0, pointerId: 9, ...to });
    const drawn = rectOf("[data-sketch] rect");
    expect({ shop: project("shop"), web: project("web"), a: cluster("/p/shop-a"), b: cluster("/p/shop-b") }).toEqual(before);
    expect(apart(drawn, before.shop)).toBe(true);
    expect(drawn).toMatchObject({ w: 298, h: before.a.h - 30 });
  });

  describe("sessions and 시아 in a section", () => {
    const node = (id: string) => rectOf(`[data-node="${id}"]`);
    const around = (box: Box, by = 10): Box => ({ x: box.x - by, y: box.y - by, w: box.w + by * 2, h: box.h + by * 2 });
    const offset = (id: string) => ({ x: node(id).x - section().x, y: node(id).y - section().y });
    const aroundSession = ({ a }: { a: Box }) => [boxed("sec", around(node("a")), { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y } })];
    const expectOffset = (id: string, was: { x: number; y: number }) => {
      expect(offset(id).x).toBeCloseTo(was.x);
      expect(offset(id).y).toBeCloseTo(was.y);
    };

    it("moves a session along with the section around it, the worktree growing around both", async () => {
      await start(aroundSession);
      const before = { offset: offset("a"), section: section(), a: cluster("/p/shop-a") };
      const drop = dragging("sec", { x: 80, y: 90 });
      expectOffset("a", before.offset);
      drop();
      expectOffset("a", before.offset);
      expect(section()).toMatchObject({ x: before.section.x + 80, y: before.section.y + 90 });
      const after = { a: node("a"), section: section(), worktree: cluster("/p/shop-a") };
      expect(wraps(after.worktree, after.section, 20, 64)).toBe(true);
      await reopen();
      expect({ a: node("a"), section: section(), worktree: cluster("/p/shop-a") }).toEqual(after);
    });

    it("takes a session dropped into it, and lets go of one taken out", async () => {
      await start(({ a }) => [boxed("sec", { x: a.x + 20, y: a.y + 260, w: 400, h: 260 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y } })]);
      dragSession("a", { x: section().x + 60 - node("a").x, y: section().y + 80 - node("a").y });
      const inside = offset("a");
      dragging("sec", { x: 100, y: 60 })();
      expectOffset("a", inside);
      dragSession("a", { x: 700, y: 0 });
      const out = node("a");
      dragging("sec", { x: 40, y: 50 })();
      expect(node("a")).toEqual(out);
    });

    it.each([
      ["in the project", ({ shop }: { shop: Box }) => [boxed("sec", { x: shop.x + 28, y: shop.y + shop.h + 28, w: 400, h: 260 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]],
      ["on the empty canvas", ({ shop }: { shop: Box }) => [boxed("sec", { x: shop.x, y: shop.y + shop.h + 400, w: 400, h: 260 })]],
    ])("brings a section %s into the worktree of the session dropped into it, without moving the section", async (_, make) => {
      await start(make);
      const before = section();
      dragSession("a", { x: before.x + 60 - node("a").x, y: before.y + 90 - node("a").y });
      expect(section()).toEqual(before);
      expect(wraps(cluster("/p/shop-a"), section(), 20, 64)).toBe(true);
      expect(apart(cluster("/p/shop-a"), cluster("/p/shop-b"))).toBe(true);
      const inside = offset("a");
      dragging("sec", { x: 150, y: 60 })();
      expectOffset("a", inside);
      await reopen();
      expect(server.items).toMatchObject([{ id: "sec", parent: { id: "wt:/p/shop-a" } }]);
      expectOffset("a", inside);
    });

    it("leaves a section of another worktree in it when a session is dropped onto it", async () => {
      await start(({ a }) => [boxed("sec", { x: a.x + 20, y: a.y + 260, w: 400, h: 260 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y } })]);
      dragSession("b", { x: section().x + 60 - node("b").x, y: section().y + 80 - node("b").y });
      await reopen();
      expect(server.items).toMatchObject([{ id: "sec", parent: { id: "wt:/p/shop-a" } }]);
    });

    it.each([
      [900, 0],
      [0, 1200],
      [-900, -900],
    ])("keeps a section with a session in it in the worktree when it is dragged %i, %i", async (x, y) => {
      await start(aroundSession);
      const before = { offset: offset("a"), shop: project("shop") };
      dragging("sec", { x, y })();
      expectOffset("a", before.offset);
      expect(wraps(cluster("/p/shop-a"), section(), 20, 64)).toBe(true);
      if (x < 0) expect(project("shop")).toEqual(before.shop);
      expect(apart(cluster("/p/shop-a"), cluster("/p/shop-b"))).toBe(true);
      expect(apart(project("shop"), project("web"))).toBe(true);
      await reopen();
      expect(server.items).toMatchObject([{ id: "sec", parent: { id: "wt:/p/shop-a" } }]);
    });

    it("moves a 시아 of the project along with its section, and out of the project with it", async () => {
      board.sias = [siaIn("shop", "bot")];
      await start(({ shop }) => [boxed("sec", around(node("bot")), { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
      const before = { offset: offset("bot"), section: section() };
      dragging("sec", { x: 0, y: 2000 })();
      expectOffset("bot", before.offset);
      expect(section()).toMatchObject({ x: before.section.x, y: before.section.y + 2000 });
      expect(onMoveSia).toHaveBeenCalledExactlyOnceWith("bot", null);
      await reopen();
      expect(server.items[0]).not.toHaveProperty("parent");
    });

    it("keeps a 시아 leaving her project in her section when it lands on the project and moves off", async () => {
      board.sias = [siaIn("shop", "bot")];
      await start(({ shop }) => [boxed("sec", around(node("bot")), { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
      const before = offset("bot");
      dragging("sec", { x: project("shop").x + project("shop").w - section().x - 100, y: 200 })();
      expect(onMoveSia).toHaveBeenCalledExactlyOnceWith("bot", null);
      expect(apart(section(), project("shop"))).toBe(true);
      expectOffset("bot", before);
    });

    it("moves a 시아 in no project along with a section on the empty canvas, and into the project it is put in", async () => {
      board.sias = [siaIn("", "bot")];
      await start(() => [boxed("sec", around(node("bot"), 20))]);
      const before = offset("bot");
      const from = section();
      dragging("sec", { x: 0, y: 1500 })();
      expectOffset("bot", before);
      expect(section()).toMatchObject({ x: from.x, y: from.y + 1500 });
      expect(onMoveSia).not.toHaveBeenCalled();
      const web = project("web");
      dragging("sec", { x: web.x + web.w / 2 - section().x - section().w / 2, y: web.y + web.h / 2 - section().y - section().h / 2 })();
      expect(onMoveSia).toHaveBeenCalledExactlyOnceWith("bot", "web");
      expectOffset("bot", before);
    });

    it("moves a 시아 along when something that grew pushes her section away", async () => {
      board.sias = [siaIn("", "bot")];
      await start(({ shop }) => {
        const at = { x: shop.x, y: shop.y + shop.h + 100 };
        return [boxed("sec", { ...at, w: 400, h: 260 })];
      });
      dragSession("bot", { x: section().x + 40 - node("bot").x, y: section().y + 60 - node("bot").y });
      const before = { offset: offset("bot"), section: section() };
      const shop = project("shop");
      const corner = document.querySelector('[data-resize="project:shop"]')!;
      const end = { x: shop.x + shop.w, y: shop.y + shop.h };
      fireEvent.pointerDown(corner, { button: 0, pointerId: 5, ...client(end) });
      fireEvent.pointerMove(corner, { button: 0, pointerId: 5, ...client({ x: end.x, y: end.y + 200 }) });
      fireEvent.pointerUp(corner, { button: 0, pointerId: 5, ...client({ x: end.x, y: end.y + 200 }) });
      expect(section()).not.toEqual(before.section);
      expectOffset("bot", before.offset);
    });

    it("moves a 시아 beside the worktree a section holds along with it", async () => {
      board.sias = [siaIn("shop", "bot")];
      await start(({ a }) => [boxed("sec", { x: a.x - 20, y: a.y - 40, w: a.w + 500, h: a.h + 60 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y }, holds: ["wt:/p/shop-a"] })]);
      dragSession("bot", { x: cluster("/p/shop-a").x + cluster("/p/shop-a").w + 60 - node("bot").x, y: cluster("/p/shop-a").y + 20 - node("bot").y });
      const before = offset("bot");
      dragging("sec", { x: 0, y: 900 })();
      expectOffset("bot", before);
      expect({ x: cluster("/p/shop-a").x - section().x }).toEqual({ x: 20 });
      const web = project("web");
      dragging("sec", { x: web.x - section().x, y: web.y - section().y })();
      expectOffset("bot", before);
    });
  });

  describe("when the mouse is let go before the canvas has drawn the last move", () => {
    const letGoEarly = (element: Element, pointerId: number, from: { clientX: number; clientY: number }, by: { x: number; y: number }) => {
      const to = { clientX: from.clientX + by.x, clientY: from.clientY + by.y };
      fireEvent.pointerDown(element, { button: 0, pointerId, ...from });
      fireEvent.pointerMove(element, { button: 0, pointerId, clientX: from.clientX + 20, clientY: from.clientY });
      act(() => {
        fireEvent.pointerMove(element, { button: 0, pointerId, ...to });
        fireEvent.pointerUp(element, { button: 0, pointerId, ...to });
      });
    };

    it("takes a worktree out of its section without growing the section", async () => {
      await start(({ a }) => [boxed("sec", { x: a.x - 20, y: a.y - 40, w: a.w + 40, h: a.h * 2 + 160 }, { parent: { id: "wt:/p/shop-a", x: a.x, y: a.y }, holds: ["wt:/p/shop-a", "wt:/p/shop-b"] })]);
      const before = section();
      letGoEarly(document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-b"]')!, 6, { clientX: 0, clientY: 0 }, { x: 0, y: 900 });
      expect(section()).toEqual(before);
      expect(apart(section(), cluster("/p/shop-b"))).toBe(true);
      await reopen();
      expect(server.items).toMatchObject([{ id: "sec", holds: ["wt:/p/shop-a"] }]);
    });

    it.each([
      ["worktree", () => document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-b"]')!, () => cluster("/p/shop-b")],
      ["section", () => document.querySelector('[data-sketch="sec"]')!, () => section()],
    ])("puts a %s where the mouse was let go, not where it last moved", async (_, handle, box) => {
      await start(({ shop }) => [boxed("sec", { x: shop.x + 28, y: shop.y + shop.h + 28, w: 200, h: 150 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
      const before = box();
      const from = client({ x: before.x + 4, y: before.y + 4 });
      fireEvent.pointerDown(handle(), { button: 0, pointerId: 6, ...from });
      fireEvent.pointerMove(handle(), { button: 0, pointerId: 6, clientX: from.clientX, clientY: from.clientY + 60 });
      fireEvent.pointerUp(handle(), { button: 0, pointerId: 6, clientX: from.clientX, clientY: from.clientY + 1500 });
      expect(box()).toMatchObject({ x: before.x, y: before.y + 1500 });
    });

    it("keeps the worktree in a section dragged by itself", async () => {
      await start(aroundWorktree);
      const before = { section: section(), a: cluster("/p/shop-a") };
      letGoEarly(document.querySelector('[data-sketch="sec"]')!, 4, client({ x: before.section.x + 4, y: before.section.y + 4 }), { x: 0, y: 1200 });
      const a = cluster("/p/shop-a");
      expect(a.y).toBeGreaterThan(before.a.y + 1000);
      expect({ x: a.x - section().x, y: a.y - section().y }).toEqual({ x: before.a.x - before.section.x, y: before.a.y - before.section.y });
      await reopen();
      expect(server.items).toMatchObject([{ id: "sec", holds: ["wt:/p/shop-a"] }]);
    });
  });

  it("pushes the worktrees a section grows over out of its way instead of taking them", async () => {
    await start(({ shop, a }) => [boxed("sec", { x: a.x, y: a.y - 400, w: 200, h: 100 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
    resizing("sec", { x: 200, y: 450 })();
    expect(apart(section(), cluster("/p/shop-a"))).toBe(true);
    expect(apart(section(), cluster("/p/shop-b"))).toBe(true);
    expect(apart(cluster("/p/shop-a"), cluster("/p/shop-b"))).toBe(true);
    expect(wraps(project("shop"), section())).toBe(true);
  });

  it("holds a worktree dropped into it, showing all of it inside", async () => {
    await start(({ shop }) => [boxed("sec", { x: shop.x + 28, y: shop.y + shop.h + 28, w: 700, h: 500 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
    const box = section();
    const b = cluster("/p/shop-b");
    const by = { x: box.x + box.w - b.w + 80 - b.x, y: box.y + 150 - b.y };
    const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-b"]')!;
    fireEvent.pointerDown(header, { button: 0, pointerId: 6, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    fireEvent.pointerUp(header, { button: 0, pointerId: 6, clientX: by.x, clientY: by.y });
    expect(wraps(section(), cluster("/p/shop-b"), 28, 48)).toBe(true);
    expect(wraps(project("shop"), section())).toBe(true);
    expect(apart(section(), cluster("/p/shop-a"))).toBe(true);
  });

  it("keeps a section bigger than the rest of its project in the project when it is nudged", async () => {
    await start(inProject);
    resizing("sec", { x: 1200, y: 1200 })();
    dragging("sec", { x: -30, y: 10 })();
    expect(wraps(project("shop"), section())).toBe(true);
  });

  it("wraps a worktree's section in the worktree and in the project however far it grows", async () => {
    await start(inWorktree);
    const drop = resizing("sec", { x: 1300, y: 1100 });
    expect(wraps(cluster("/p/shop-a"), section(), 20, 64)).toBe(true);
    expect(wraps(project("shop"), cluster("/p/shop-a"))).toBe(true);
    drop();
    expect(wraps(cluster("/p/shop-a"), section(), 20, 64)).toBe(true);
    expect(wraps(project("shop"), cluster("/p/shop-a"))).toBe(true);
    expect(apart(project("shop"), project("web"))).toBe(true);
    expect(apart(cluster("/p/shop-a"), cluster("/p/shop-b"))).toBe(true);
  });

  it("wraps a section holding a worktree in the project, still, growing and shrinking", async () => {
    await start(aroundWorktree);
    expect(wraps(project("shop"), section())).toBe(true);
    const drop = resizing("sec", { x: 900, y: 1500 });
    expect(wraps(project("shop"), section())).toBe(true);
    drop();
    expect(wraps(project("shop"), section())).toBe(true);
    resizing("sec", { x: -400, y: -900 })();
    expect(wraps(project("shop"), section())).toBe(true);
  });

  it("lets a section dragged out of its project go, the project closing up behind it", async () => {
    await start(inProject);
    const shop = project("shop");
    const before = section();
    dragging("sec", { x: 0, y: 3000 })();
    expect(section()).toEqual({ ...before, y: before.y + 3000 });
    expect(wraps(project("shop"), section())).toBe(false);
    expect(project("shop").w).toBeLessThan(shop.w);
  });

  it("resizes a section around a project without moving the project, and keeps holding it", async () => {
    await start(aroundProject);
    const shop = project("shop");
    const before = section();
    const drop = resizing("sec", { x: 120, y: 200 });
    expect(project("shop")).toEqual(shop);
    drop();
    expect(section()).toEqual({ ...before, w: before.w + 120, h: before.h + 200 });
    expect(project("shop")).toEqual(shop);
    expect(apart(section(), project("web"))).toBe(true);
    dragging("sec", { x: 0, y: 2000 })();
    expect(project("shop")).toEqual({ ...shop, y: shop.y + 2000 });
  });

  it("keeps a frame's sections where they are when the frame is resized after a section widened it up and left", async () => {
    await start(({ shop }) => [boxed("sec", { x: shop.x - 200, y: shop.y - 150, w: 180, h: 120 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })]);
    const before = section();
    const shop = project("shop");
    const corner = document.querySelector('[data-resize="project:shop"]')!;
    const end = { x: shop.x + shop.w, y: shop.y + shop.h };
    fireEvent.pointerDown(corner, { button: 0, pointerId: 5, ...client(end) });
    fireEvent.pointerMove(corner, { button: 0, pointerId: 5, ...client({ x: end.x + 200, y: end.y + 100 }) });
    expect(section()).toEqual(before);
    fireEvent.pointerUp(corner, { button: 0, pointerId: 5, ...client({ x: end.x + 200, y: end.y + 100 }) });
    expect(section()).toEqual(before);
    expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y, w: shop.w + 200, h: shop.h + 100 });
  });

  describe("tidying from the right-click menu", () => {
    const node = (id: string) => rectOf(`[data-node="${id}"]`);
    const tidy = (selector: string, label: string) => {
      fireEvent.contextMenu(document.querySelector(selector)!, { clientX: 5, clientY: 5 });
      const item = [...document.querySelectorAll('[role="menuitem"]')].find((entry) => entry.textContent?.includes(label));
      if (!item) {
        const group = [...document.querySelectorAll('[role="menuitem"]')].find((entry) => entry.textContent?.trim().startsWith("정리"))!;
        fireEvent.pointerEnter(group);
        fireEvent.mouseEnter(group);
        fireEvent.click(group);
      }
      fireEvent.click([...document.querySelectorAll('[role="menuitem"]')].find((entry) => entry.textContent?.includes(label))!);
    };
    const scattered = async () => {
      localStorage.setItem(KEY, JSON.stringify({ positions: { a: { x: 300, y: 200 }, b: { x: 1200, y: 900 }, w: { x: 4000, y: 2500 } }, viewport: { x: 0, y: 0, zoom: 1 } }));
      server.items = [];
      await open();
    };

    it("tidies only the project from its empty inside, and only the worktree from a session", async () => {
      await scattered();
      const shop = project("shop");
      const web = project("web");
      tidy('[data-node="a"]', "워크트리 정리하기");
      expect(project("shop")).toEqual(shop);
      expect(node("b")).toMatchObject({ x: 1200, y: 900 });
      tidy('[data-project="shop"]', "프로젝트 정리하기");
      expect(project("shop")).toMatchObject({ x: shop.x, y: shop.y });
      expect(cluster("/p/shop-b").y - (cluster("/p/shop-a").y + cluster("/p/shop-a").h)).toBe(56);
      expect(project("web")).toEqual(web);
    });

    it("tidies the project frames from the empty canvas and with L, wrapping their sections still", async () => {
      await scattered();
      const shop = project("shop");
      server.items = [boxed("sec", { x: shop.x - 300, y: shop.y - 200, w: 200, h: 150 }, { parent: { id: "project:shop", x: shop.x, y: shop.y } })];
      cleanup();
      await open();
      const before = { x: section().x - node("a").x, y: section().y - node("a").y };
      tidy("svg", "캔버스 정리하기");
      expect(project("web").x - (project("shop").x + project("shop").w)).toBeCloseTo(72);
      expect(project("web").y).toBeCloseTo(project("shop").y);
      expect({ x: section().x - node("a").x, y: section().y - node("a").y }).toEqual(before);
      expect(wraps(project("shop"), section())).toBe(true);
      const once = [project("shop"), project("web"), section(), node("a"), node("b"), node("w")];
      fireEvent.keyDown(window, { key: "l" });
      expect([project("shop"), project("web"), section(), node("a"), node("b"), node("w")]).toEqual(once);
    });
  });
});
