import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import type { SketchAgent, SketchItem, SketchPoint } from "@/common/sketch/types";
import type { CanvasAgentContext } from "./AgentShape";
import type { Sketch } from "../model/useSketch";
import type { TreeFrames } from "@/common/sketch/tree";
import type { Cable } from "../model/cables";
import { SketchCapture, SketchItems, useSketchTools, type SketchTool } from "./SketchLayer";

interface HarnessProps {
  tool: SketchTool | "select";
  nodeRectOf?: (id: string) => { x: number; y: number; w: number; h: number } | null;
  agents?: CanvasAgentContext;
  nodeAt?: (point: SketchPoint) => string | null;
  onConnect?: (from: string, to: string) => void;
  onPlaceAgent?: (box: { x: number; y: number; w: number; h: number }) => void;
  initial?: SketchItem[];
  onDone?: () => void;
  onItems?: (items: SketchItem[]) => void;
  frames?: TreeFrames;
  cables?: ReadonlyMap<string, Cable>;
}

function Harness({ tool, initial = [], onDone = () => undefined, onItems, frames, agents, nodeAt, onConnect, nodeRectOf, onPlaceAgent, cables }: HarnessProps) {
  const [items, setItems] = useState(initial);
  const sketch: Sketch = {
    items,
    now: () => items,
    change: (edit) =>
      setItems((current) => {
        const next = edit(current);
        onItems?.(next);
        return next;
      }),
    follow: () => undefined,
    undo: () => undefined,
    redo: () => undefined,
  };
  const ui = useSketchTools({ sketch, tool, zoom: 1, passive: false, toWorld: (x, y) => ({ x, y }), onDone, frames, newId: () => "new", agents, nodeAt, onConnect, onPlaceAgent });
  return (
    <svg>
      <foreignObject>
        <button type="button" onClick={() => ui.place({ ...blankAgent, id: "placed" })}>
          놓기
        </button>
      </foreignObject>
      <SketchItems ui={ui} agents={agents} nodeRectOf={nodeRectOf} cables={cables} />
      {tool !== "select" && <SketchCapture ui={ui} />}
    </svg>
  );
}

const blankAgent: SketchAgent = { kind: "agent", id: "b", x: 40, y: 50, w: 220, h: 140, color: "ink", shape: "star", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null, cwd: "/repo" };

const note: SketchItem = { kind: "note", id: "n1", x: 0, y: 0, w: 200, h: 160, color: "yellow", text: "할 일" };

describe("SketchLayer", () => {
  it("drops a memo where the memo tool clicks, opens it for typing and goes back to the pointer", () => {
    const onDone = vi.fn();
    const onItems = vi.fn();
    const { container } = render(<Harness tool="note" onDone={onDone} onItems={onItems} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 40, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(capture, { button: 0, clientX: 40, clientY: 50, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ kind: "note", id: "new", x: 40, y: 50, text: "" })]);
    expect(onDone).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "메모 내용" }));
  });

  it("draws a box the size of the drag", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="rect" onItems={onItems} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(capture, { clientX: 60, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 60, clientY: 180, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ kind: "rect", x: 60, y: 100, w: 40, h: 80 })]);
  });

  it("draws a pen stroke through the points it passed", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="pen" onItems={onItems} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(capture, { clientX: 20, clientY: 0, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ kind: "pen", points: [[0, 0], [20, 0], [20, 20]] })]);
  });

  it("selects a memo with a click, and Delete removes it", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[note]} onItems={onItems} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 10, clientY: 10, pointerId: 1 });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete" }));
    });
    expect(onItems).toHaveBeenLastCalledWith([]);
  });

  it("shows no color bar when an item is picked, and opens it with a right-click on the item", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[note]} onItems={onItems} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(screen.queryByRole("toolbar", { name: "그림 색" })).toBeNull();
    fireEvent.contextMenu(item);
    fireEvent.click(within(screen.getByRole("toolbar", { name: "그림 색" })).getByRole("button", { name: "파랑" }));
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ id: "n1", color: "blue" })]);
  });

  it("draws a section in the colour picked for it", () => {
    const section: SketchItem = { kind: "section", id: "s", x: 0, y: 0, w: 300, h: 200, color: "gray", title: "묶음" };
    const { container } = render(<Harness tool="select" initial={[section]} />);
    expect(container.querySelector(".fill-swatch-red\\/25")).toBeNull();
    fireEvent.contextMenu(container.querySelector('[data-sketch="s"]')!);
    fireEvent.click(screen.getByRole("button", { name: "빨강" }));
    expect(container.querySelector(".fill-swatch-red\\/25")).not.toBeNull();
  });

  it("moves a memo by dragging it", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[note]} onItems={onItems} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(item, { clientX: 40, clientY: 30, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 40, clientY: 30, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ id: "n1", x: 30, y: 20 })]);
  });

  it("edits a memo's text on double-click", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[note]} onItems={onItems} />);
    fireEvent.doubleClick(container.querySelector("[data-sketch='n1']")!);
    const box = screen.getByRole("textbox", { name: "메모 내용" });
    box.textContent = "나중에 볼 일";
    fireEvent.blur(box);
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ id: "n1", text: "나중에 볼 일" })]);
  });

  it("resizes a selected memo from its corner handle", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[note]} onItems={onItems} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 10, clientY: 10, pointerId: 1 });
    const handle = screen.getByLabelText("크기 조절");
    fireEvent.pointerDown(handle, { button: 0, clientX: 200, clientY: 160, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 300, clientY: 260, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 320, clientY: 280, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ id: "n1", w: 320, h: 280 })]);
  });

  it("joins the worktree frame it is dropped in and moves when that frame moves", () => {
    const onItems = vi.fn();
    const frame = (x: number): TreeFrames => ({ frames: [{ id: "wt:a", rect: { x, y: 0, w: 500, h: 1000 } }], origins: new Map([["wt:a", { x, y: 0 }]]) });
    const { container, rerender } = render(<Harness tool="select" initial={[note]} onItems={onItems} frames={frame(300)} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(item, { clientX: 410, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 410, clientY: 10, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ x: 400, parent: { id: "wt:a", x: 300, y: 0 } })]);

    rerender(<Harness tool="select" initial={[note]} onItems={onItems} frames={frame(350)} />);
    expect(container.querySelector("[data-sketch='n1'] rect")?.getAttribute("x")).toBe("450");
  });

  it("leaves its frame when dragged out of it", () => {
    const onItems = vi.fn();
    const frames: TreeFrames = { frames: [{ id: "wt:a", rect: { x: 0, y: 0, w: 500, h: 1000 } }], origins: new Map([["wt:a", { x: 0, y: 0 }]]) };
    const inFrame: SketchItem = { ...note, parent: { id: "wt:a", x: 0, y: 0 } };
    const { container } = render(<Harness tool="select" initial={[inFrame]} onItems={onItems} frames={frames} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(item, { clientX: 810, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 810, clientY: 10, pointerId: 1 });
    expect(onItems.mock.lastCall?.[0][0]).not.toHaveProperty("parent");
  });

  it("joins the innermost section or frame that holds it whole where it is dropped", () => {
    const onItems = vi.fn();
    const frames: TreeFrames = { frames: [{ id: "project:shop", rect: { x: 0, y: 0, w: 2000, h: 2000 } }], origins: new Map([["project:shop", { x: 0, y: 0 }]]) };
    const section: SketchItem = { kind: "section", id: "s1", x: 500, y: 500, w: 600, h: 600, color: "gray", title: "섹션", parent: { id: "project:shop", x: 0, y: 0 } };
    const { container } = render(<Harness tool="select" initial={[note, section]} onItems={onItems} frames={frames} />);
    const item = container.querySelector("[data-sketch='n1']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(item, { clientX: 610, clientY: 610, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 610, clientY: 610, pointerId: 1 });
    expect(onItems.mock.lastCall?.[0].find((entry: SketchItem) => entry.id === "n1")).toMatchObject({ x: 600, y: 600, parent: { id: "s1", x: 500, y: 500 } });
  });

  it("links the selected words when a URL is pasted over them, and shows the link by its name", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[{ ...note, text: "리뷰 답장" }]} onItems={onItems} />);
    fireEvent.doubleClick(container.querySelector("[data-sketch='n1']")!);
    const box = screen.getByRole("textbox", { name: "메모 내용" });
    const range = document.createRange();
    range.setStart(box.firstChild!, 3);
    range.setEnd(box.firstChild!, 5);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    fireEvent.paste(box, { clipboardData: { getData: () => "https://github.com/x/pull/1" } });
    expect(box.textContent).toBe("리뷰 답장");
    fireEvent.blur(box);
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ text: "리뷰 [답장](https://github.com/x/pull/1)" })]);
    expect(screen.getByRole("link", { name: "답장" }).getAttribute("href")).toBe("https://github.com/x/pull/1");
  });

  it("keeps showing a link by its name while the memo is edited, and saves it back as a link", () => {
    const onItems = vi.fn();
    const url = "obsidian://open?vault=second-brain&file=00%20Inbox%2FCOMP-623";
    const { container } = render(<Harness tool="select" initial={[{ ...note, text: `[바텀시트 회고](${url})\n${url}` }]} onItems={onItems} />);
    fireEvent.doubleClick(container.querySelector("[data-sketch='n1']")!);
    const box = screen.getByRole("textbox", { name: "메모 내용" });
    expect(box.textContent).toBe(`바텀시트 회고\n${url}`);
    expect(box.querySelector("a")?.textContent).toBe("바텀시트 회고");
    box.append(" 끝");
    fireEvent.blur(box);
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ text: `[바텀시트 회고](${url})\n${url} 끝` })]);
  });

  const running: SketchAgent = { kind: "agent", id: "g", x: 400, y: 0, w: 200, h: 140, color: "ink", shape: "rect", role: null, persona: null, prompt: "일", model: null, effort: null, sessionId: "s1", cwd: "/repo" };
  const agents = (overrides: Partial<CanvasAgentContext> = {}): CanvasAgentContext => ({
    roles: DEFAULT_ROLES,
    sessionOf: () => undefined,
    folders: [],
    folderOf: () => null,
    onStart: vi.fn(),
    onFolder: vi.fn(),
    onOpen: vi.fn(),
    onResend: vi.fn(),
    onHandoff: vi.fn(),
    ...overrides,
  });

  it("hands the agent tool's click to the setup instead of placing a shape", () => {
    const onItems = vi.fn();
    const onPlaceAgent = vi.fn();
    const onDone = vi.fn();
    const { container } = render(<Harness tool="agent" onItems={onItems} onPlaceAgent={onPlaceAgent} onDone={onDone} agents={agents()} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 40, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(capture, { button: 0, clientX: 40, clientY: 50, pointerId: 1 });
    expect(onPlaceAgent).toHaveBeenCalledWith({ x: 40, y: 50, w: 220, h: 140 });
    expect(onDone).toHaveBeenCalled();
    expect(onItems).not.toHaveBeenCalled();
  });

  it("places a set-up agent with no task box; the task is given in the session panel", () => {
    const onItems = vi.fn();
    render(<Harness tool="select" onItems={onItems} agents={agents()} />);
    fireEvent.click(screen.getByRole("button", { name: "놓기" }));
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ id: "placed", shape: "star", sessionId: null })]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("opens a running agent's session in the panel when the shape is clicked", () => {
    const context = agents();
    const { container } = render(<Harness tool="select" initial={[running]} agents={context} />);
    const shape = container.querySelector('[data-sketch="g"]')!;
    fireEvent.pointerDown(shape, { button: 0, clientX: 420, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(shape, { button: 0, clientX: 420, clientY: 20, pointerId: 1 });
    expect(context.onOpen).toHaveBeenCalledWith("s1");
  });

  it("starts an agent that has not started yet when the shape is clicked, without a task", () => {
    const context = agents();
    const { container } = render(<Harness tool="select" initial={[blankAgent]} agents={context} />);
    const shape = container.querySelector('[data-sketch="b"]')!;
    fireEvent.pointerDown(shape, { button: 0, clientX: 60, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(shape, { button: 0, clientX: 60, clientY: 60, pointerId: 1 });
    expect(context.onStart).toHaveBeenCalledWith("b");
  });

  it("moves an agent without opening it when the shape is dragged", () => {
    const context = agents();
    const { container } = render(<Harness tool="select" initial={[running]} agents={context} />);
    const shape = container.querySelector('[data-sketch="g"]')!;
    fireEvent.pointerDown(shape, { button: 0, clientX: 420, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(shape, { clientX: 520, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(shape, { clientX: 520, clientY: 20, pointerId: 1 });
    expect(context.onOpen).not.toHaveBeenCalled();
  });

  it("draws a section with its name", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="section" onItems={onItems} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(capture, { clientX: 500, clientY: 400, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 500, clientY: 400, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ kind: "section", title: "섹션", w: 500, h: 400 })]);
  });

  it("carries the drawings that are a section's own along when the section is dragged, and leaves the rest", () => {
    const onItems = vi.fn();
    const section: SketchItem = { kind: "section", id: "s", x: 0, y: 0, w: 500, h: 400, color: "gray", title: "섹션" };
    const inside: SketchItem = { ...note, id: "in", x: 100, y: 100, parent: { id: "s", x: 0, y: 0 } };
    const outside: SketchItem = { ...note, id: "out", x: 600, y: 0 };
    const { container } = render(<Harness tool="select" initial={[section, inside, outside]} onItems={onItems} />);
    const item = container.querySelector("[data-sketch='s']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(item, { clientX: 60, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 60, clientY: 40, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: "s", x: 50, y: 30 }),
      expect.objectContaining({ id: "in", x: 100, y: 100, parent: { id: "s", x: 0, y: 0 } }),
      expect.objectContaining({ id: "out", x: 600, y: 0 }),
    ]);
    expect(container.querySelector("[data-sketch='in'] rect")?.getAttribute("x")).toBe("150");
  });

  it("leaves the drawings of a deleted section where they are shown, belonging to no section", () => {
    const onItems = vi.fn();
    const section: SketchItem = { kind: "section", id: "s", x: 0, y: 0, w: 500, h: 400, color: "gray", title: "섹션" };
    const inside: SketchItem = { ...note, id: "in", x: 100, y: 100, parent: { id: "s", x: 0, y: 0 } };
    const { container } = render(<Harness tool="select" initial={[section, inside]} onItems={onItems} />);
    const item = container.querySelector("[data-sketch='s']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(item, { clientX: 310, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 310, clientY: 10, pointerId: 1 });
    fireEvent.keyDown(window, { key: "Delete" });
    const [left] = onItems.mock.lastCall?.[0] ?? [];
    expect(left).toMatchObject({ id: "in", x: 400, y: 100 });
    expect(left).not.toHaveProperty("parent");
  });

  it("shows a secret memo's key names and hides every value", () => {
    render(<Harness tool="select" initial={[{ kind: "secret", id: "k", x: 0, y: 0, w: 200, h: 120, color: "gray", keys: ["DB_PASSWORD"] }]} />);
    expect(screen.getByText("DB_PASSWORD")).toBeTruthy();
    expect(screen.getByText("••••••")).toBeTruthy();
  });

  it("attaches an arrow drawn from a memo to an agent, and sends the memo once to the running agent", () => {
    const onItems = vi.fn();
    const context = agents();
    const { container } = render(<Harness tool="arrow" initial={[note, running]} onItems={onItems} agents={context} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 100, clientY: 80, pointerId: 1 });
    fireEvent.pointerMove(capture, { clientX: 450, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 450, clientY: 60, pointerId: 1 });
    expect(onItems.mock.lastCall?.[0].at(-1)).toMatchObject({ kind: "arrow", from: "n1", to: "g" });
    expect(context.onResend).toHaveBeenCalledWith("s1", "할 일");
  });

  it("offers 다시 보내기 on an arrow from a memo to a running agent", () => {
    const context = agents();
    render(<Harness tool="select" initial={[note, running, { kind: "arrow", id: "r", x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from: "n1", to: "g" }]} agents={context} />);
    fireEvent.click(screen.getByRole("button", { name: "다시 보내기" }));
    expect(context.onResend).toHaveBeenCalledWith("s1", "할 일");
  });

  it("joins two session boxes with an arrow drawn between them, as 잇기 did", () => {
    const onItems = vi.fn();
    const onConnect = vi.fn();
    const { container } = render(<Harness tool="arrow" onItems={onItems} nodeAt={(point) => (point.x < 100 ? "a" : "b")} onConnect={onConnect} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(capture, { clientX: 300, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 300, clientY: 10, pointerId: 1 });
    expect(onConnect).toHaveBeenCalledWith("a", "b", { x: 300, y: 10 });
    expect(onItems).not.toHaveBeenCalled();
  });

  it("drags an agent that holds a session even while it was being edited", () => {
    const onItems = vi.fn();
    const { container } = render(<Harness tool="select" initial={[running]} onItems={onItems} agents={agents()} />);
    const shape = container.querySelector('[data-sketch="g"]')!;
    fireEvent.doubleClick(shape);
    fireEvent.pointerDown(shape, { button: 0, clientX: 420, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(shape, { clientX: 520, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(shape, { clientX: 520, clientY: 20, pointerId: 1 });
    expect(onItems.mock.lastCall?.[0][0]).toMatchObject({ x: 500 });
  });

  it("draws an agent in the color picked for it", () => {
    const { container } = render(<Harness tool="select" initial={[{ ...running, color: "blue" }]} agents={agents()} />);
    expect(container.querySelector('[data-shape] > *')?.getAttribute("class")).toContain("stroke-swatch-blue");
  });

  it("attaches an arrow from an agent to a session box already on the canvas", () => {
    const onItems = vi.fn();
    const onConnect = vi.fn();
    const { container } = render(<Harness tool="arrow" initial={[running]} onItems={onItems} agents={agents()} nodeAt={(point) => (point.x > 700 ? "old" : null)} onConnect={onConnect} />);
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 450, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(capture, { clientX: 800, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 800, clientY: 60, pointerId: 1 });
    expect(onItems.mock.lastCall?.[0].at(-1)).toMatchObject({ kind: "arrow", from: "g", to: "old" });
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("moves an arrow's end onto another item with the end handle", () => {
    const onItems = vi.fn();
    const arrowItem: SketchItem = { kind: "arrow", id: "r", x1: 100, y1: 80, x2: 450, y2: 60, color: "ink", from: "n1", to: "g" };
    const other: SketchItem = { ...note, id: "n2", x: 0, y: 400 };
    const { container } = render(<Harness tool="select" initial={[note, running, other, arrowItem]} onItems={onItems} agents={agents()} />);
    fireEvent.pointerDown(container.querySelector('[data-sketch="r"]')!, { button: 0, clientX: 300, clientY: 70, pointerId: 1 });
    fireEvent.pointerUp(container.querySelector('[data-sketch="r"]')!, { button: 0, clientX: 300, clientY: 70, pointerId: 1 });
    const handle = screen.getByLabelText("화살표 끝 옮기기");
    fireEvent.pointerDown(handle, { button: 0, clientX: 400, clientY: 66, pointerId: 2 });
    fireEvent.pointerMove(handle, { clientX: 100, clientY: 450, pointerId: 2 });
    fireEvent.pointerUp(handle, { clientX: 100, clientY: 450, pointerId: 2 });
    expect(onItems.mock.lastCall?.[0].find((item: SketchItem) => item.id === "r")).toMatchObject({ from: "n1", to: "n2" });
  });

  it("runs an arrow between a memo and an agent along the cable laid for it", () => {
    const point = { x: 210, y: 300 };
    const cable = { points: [{ x: 200, y: 80 }, point], d: "M 200 80 L 210 300", mid: point, start: { x: 200, y: 80 }, end: point };
    const { container } = render(<Harness tool="select" initial={[note, running, { kind: "arrow", id: "r", x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "n1", to: "g" }]} agents={agents()} cables={new Map([["r", cable]])} />);
    expect(container.querySelector('[data-sketch="r"] path')?.getAttribute("d")).toBe(cable.d);
  });

  it("offers 넘기기 on an arrow from a running agent to a session box, and hands over once pressed", () => {
    const context = agents();
    render(<Harness tool="select" initial={[running, { kind: "arrow", id: "h", x1: 0, y1: 0, x2: 900, y2: 60, color: "ink", from: "g", to: "old" }]} agents={context} nodeRectOf={(id) => (id === "old" ? { x: 800, y: 0, w: 200, h: 120 } : null)} />);
    fireEvent.click(screen.getByRole("button", { name: "넘기기" }));
    expect(context.onHandoff).toHaveBeenCalledWith("s1", "old");
  });
});

describe("an arrow's selection", () => {
  const session = { x: 800, y: 0, w: 200, h: 120 };
  const joined: SketchItem = { kind: "arrow", id: "h", x1: 5000, y1: 5000, x2: 6000, y2: 6000, color: "ink", from: "n1", to: "old" };
  const pick = (id: string, shiftKey = false) => {
    const item = document.querySelector(`[data-sketch='${id}']`)!;
    fireEvent.pointerDown(item, { button: 0, clientX: 1, clientY: 1, pointerId: 1, shiftKey });
    fireEvent.pointerUp(item, { clientX: 1, clientY: 1, pointerId: 1, shiftKey });
  };
  const outline = () => document.querySelector("rect.stroke-focus.pointer-events-none");

  it("shows its two ends and no box around it", () => {
    render(<Harness tool="select" initial={[note, joined]} nodeRectOf={(id) => (id === "old" ? session : null)} />);
    pick("h");
    expect(document.querySelectorAll("circle[data-sketch-ui]")).toHaveLength(2);
    expect(outline()).toBeNull();
  });

  it("is boxed where it is drawn, not where it was first put, when picked with another item", () => {
    render(<Harness tool="select" initial={[note, joined]} nodeRectOf={(id) => (id === "old" ? session : null)} />);
    pick("n1");
    pick("h", true);
    expect(Number(outline()?.getAttribute("width"))).toBeLessThan(1100);
  });
});

describe("a simulator's line in the drawings", () => {
  const phone: SketchItem = { kind: "simulator", id: "sim", x: 0, y: 0, w: 320, h: 720, color: "ink", device: null };
  const line: SketchItem = { kind: "arrow", id: "r", x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "sim", to: "old" };

  it("is left to the session lines to draw, and goes when its simulator is deleted", () => {
    const onItems = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Harness tool="select" initial={[phone, line]} onItems={onItems} />
      </QueryClientProvider>,
    );
    expect(document.querySelector("[data-sketch='r']")).toBeNull();
    const item = document.querySelector("[data-sketch='sim']")!;
    fireEvent.pointerDown(item, { button: 0, clientX: 1, clientY: 1, pointerId: 1 });
    fireEvent.pointerUp(item, { clientX: 1, clientY: 1, pointerId: 1 });
    fireEvent.keyDown(window, { key: "Delete" });
    expect(onItems).toHaveBeenLastCalledWith([]);
  });
});
