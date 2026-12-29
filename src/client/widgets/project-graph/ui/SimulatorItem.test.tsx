import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sketchItemSchema } from "@/common/sketch/schema";
import type { SketchItem } from "@/common/sketch/types";
import { targetAt } from "@/common/sketch/wiring";
import { SketchCapture, SketchItems, type SketchTool, useSketchTools } from "./SketchLayer";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const frame = { path: "/data/screen.jpg", width: 1206, height: 2622 };
vi.mock("@/client/features/screen-feedback", async (original) => ({ ...(await original<object>()), captureScreen: async () => frame }));

const placed: SketchItem = { kind: "simulator", id: "s1", x: 0, y: 0, w: 320, h: 700, color: "ink", device: { udid: PHONE, name: "iPhone 18 Pro" } };

function Canvas({ tool, initial, onItems }: { tool: SketchTool | "select"; initial: SketchItem[]; onItems: (items: SketchItem[]) => void }) {
  const [items, setItems] = useState(initial);
  const change = (edit: (items: SketchItem[]) => SketchItem[]) =>
    setItems((current) => {
      const next = edit(current);
      onItems(next);
      return next;
    });
  const ui = useSketchTools({ sketch: { items, now: () => items, change, follow: change, undo: () => undefined, redo: () => undefined }, tool, zoom: 1, passive: false, toWorld: (x, y) => ({ x, y }), onDone: () => undefined, newId: () => "new" });
  return (
    <svg>
      <SketchItems ui={ui} />
      {tool !== "select" && <SketchCapture ui={ui} />}
    </svg>
  );
}

function draw(tool: SketchTool | "select", initial: SketchItem[] = []) {
  const onItems = vi.fn();
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <Canvas tool={tool} initial={initial} onItems={onItems} />
    </QueryClientProvider>,
  );
  return { onItems, container };
}

const drag = (target: Element, by: number) => {
  fireEvent.pointerDown(target, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerMove(target, { clientX: 10 + by, clientY: 10, pointerId: 1 });
  fireEvent.pointerUp(target, { clientX: 10 + by, clientY: 10, pointerId: 1 });
};

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) =>
    Response.json(init?.method === "POST" ? { ok: true } : { ok: true, simulators: [{ udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: false, keptOff: false }] }),
  );
});

describe("a simulator on the canvas", () => {
  it("is put where the tool clicks and shows the booted one a person picks", async () => {
    const { container, onItems } = draw("simulator");
    const capture = container.querySelector("[data-sketch-capture]")!;
    fireEvent.pointerDown(capture, { button: 0, clientX: 40, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(capture, { clientX: 40, clientY: 50, pointerId: 1 });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ kind: "simulator", id: "new", x: 40, y: 50, device: null })]);
    fireEvent.click(await screen.findByRole("button", { name: "iPhone 18 Pro iOS 27.2" }));
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ device: { udid: PHONE, name: "iPhone 18 Pro" } })]);
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
  });

  it("lists Android emulators too and shows the one a person picks", async () => {
    const emulator = { udid: "android:Galaxy_Fold", name: "Galaxy Fold", os: "Android 16", booted: true, touchBlocked: false, keptOff: false, serial: "emulator-5554" };
    vi.mocked(globalThis.fetch).mockImplementation(async (input) =>
      String(input).endsWith("/shape") ? Response.json({ ok: true, rotation: 0, width: 1080, height: 2400, turned: 0 }) : Response.json({ ok: true, simulators: [emulator] }),
    );
    const { onItems } = draw("select", [{ ...placed, device: null }]);
    fireEvent.click(await screen.findByRole("button", { name: "Galaxy Fold Android 16" }));
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ device: { udid: "android:Galaxy_Fold", name: "Galaxy Fold" } })]);
    expect(await screen.findByRole("button", { name: "뒤로" })).toBeTruthy();
  });

  it("moves by its header, while a drag on the screen stays in the simulator", async () => {
    const { onItems } = draw("select", [placed]);
    drag(await screen.findByRole("img"), 50);
    expect(onItems).not.toHaveBeenCalled();
    drag(screen.getByText("iPhone 18 Pro"), 50);
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ x: 50 })]);
  });

  it("takes the arrows joined to it along when it is deleted, and leaves the others", async () => {
    const arrow = (id: string, from: string, to: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 10, y2: 10, color: "ink", from, to });
    const other = arrow("other", "session", "memo");
    const { onItems } = draw("select", [placed, arrow("out", "s1", "session"), arrow("in", "session", "s1"), other]);
    drag(await screen.findByText("iPhone 18 Pro"), 0);
    fireEvent.keyDown(window, { key: "Delete" });
    expect(onItems).toHaveBeenLastCalledWith([other]);
  });

  it("stops on the shown screen to comment, and keeps the comments when the live screen is back", async () => {
    const { onItems } = draw("select", [placed]);
    fireEvent.click(await screen.findByRole("button", { name: "화면 멈추고 코멘트 달기" }));
    const surface = await screen.findByTestId("comment-surface");
    surface.getBoundingClientRect = () => new DOMRect(0, 0, 100, 200);
    fireEvent.pointerDown(surface, { button: 0, clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "코멘트" }), { target: { value: "글자가 잘려요" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    const comment = expect.objectContaining({ frame, x: 0.5, y: 0.25, text: "글자가 잘려요", sent: false });
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ frame, comments: [comment] })]);
    fireEvent.click(screen.getByRole("button", { name: "실시간 화면으로" }));
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ frame: undefined, comments: [comment] })]);
    fireEvent.click(screen.getByRole("button", { name: "코멘트 1 보기" }));
    expect(await screen.findByTestId("comment-surface")).toBeTruthy();
  });

  it("keeps a screenshot in the simulator's list", async () => {
    const { onItems } = draw("select", [placed]);
    fireEvent.click(await screen.findByRole("button", { name: "화면 캡처" }));
    expect(await screen.findByRole("button", { name: /캡처\s*\d/ })).toBeTruthy();
    expect(onItems).toHaveBeenLastCalledWith([expect.objectContaining({ captures: [expect.objectContaining({ kind: "image", path: frame.path, sent: false })] })]);
  });

  it("is kept in the saved drawing and takes an arrow's end", () => {
    expect(sketchItemSchema.parse(placed)).toEqual(placed);
    expect(targetAt({ x: 20, y: 20 }, [placed], [])).toBe("s1");
  });
});
