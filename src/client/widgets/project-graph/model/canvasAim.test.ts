import { beforeEach, describe, expect, it } from "vitest";
import { centerView, fitView, forgetReturn, requestAim, returnFromAim, takeAim, toggleBoxAim, useCanvasAimStore } from "./canvasAim";

const screen = { w: 1000, h: 800 };
const inset = { side: 64, top: 200, bottom: 64 };
const place = (point: { x: number; y: number }, view: { x: number; y: number; zoom: number }) => ({ x: point.x * view.zoom + view.x, y: point.y * view.zoom + view.y });

describe("fitView", () => {
  it("shrinks what is larger than the screen until it is inside the margins", () => {
    const view = fitView({ x: 100, y: 100, w: 1744, h: 600 }, screen, inset);
    expect(view.zoom).toBeCloseTo(0.5);
    expect(place({ x: 100, y: 100 }, view).x).toBeCloseTo(64);
    expect(place({ x: 100, y: 100 }, view).y).toBeGreaterThanOrEqual(200);
  });

  it("never enlarges past 100%", () => {
    expect(fitView({ x: 0, y: 0, w: 10, h: 10 }, screen, inset).zoom).toBe(1);
  });
});

describe("centerView", () => {
  const box = { x: 5000, y: 3000, w: 260, h: 140 };

  it("puts the box in the middle of the free space and keeps the zoom", () => {
    const view = centerView(box, screen, inset, 1.2);
    expect(view.zoom).toBeCloseTo(1.2);
    const middle = place({ x: 5130, y: 3070 }, view);
    expect(middle.x).toBeCloseTo(500);
    expect(middle.y).toBeCloseTo(468);
  });

  it("comes closer when the canvas is too far out to read", () => {
    expect(centerView(box, screen, inset, 0.25).zoom).toBeCloseTo(0.8);
  });
});

describe("the canvas's next view", () => {
  const before = { x: 1, y: 2, zoom: 0.5 };
  beforeEach(() => useCanvasAimStore.setState({ pending: null, returnTo: null }));

  it("goes back to where a search started, however many times it moved the view", () => {
    requestAim(":all", { kind: "projects", repos: ["shop"] }, { comeBack: true });
    takeAim(before);
    requestAim(":all", { kind: "projects", repos: ["blog"] }, { comeBack: true });
    takeAim({ x: 9, y: 9, zoom: 1 });
    returnFromAim(":all");
    expect(useCanvasAimStore.getState()).toMatchObject({ pending: { canvas: ":all", target: { kind: "view", view: before } }, returnTo: null });
  });

  it("keeps the way back on its own canvas", () => {
    requestAim("shop", { kind: "session", id: "a" }, { comeBack: true });
    takeAim(before);
    returnFromAim(":all");
    expect(useCanvasAimStore.getState().pending).toBeNull();
    requestAim(":all", { kind: "session", id: "b" }, { comeBack: true });
    takeAim({ x: 3, y: 3, zoom: 1 });
    returnFromAim(":all");
    expect(useCanvasAimStore.getState().pending?.target).toEqual({ kind: "view", view: { x: 3, y: 3, zoom: 1 } });
  });

  it("lets the way back go once something else moves the view", () => {
    requestAim(":all", { kind: "box", id: "a" }, { comeBack: true });
    takeAim(before);
    requestAim(":all", { kind: "projects", repos: ["shop"] });
    takeAim({ x: 9, y: 9, zoom: 1 });
    returnFromAim(":all");
    expect(useCanvasAimStore.getState()).toMatchObject({ pending: null, returnTo: null });
  });

  it("goes to a box on the first press and back on the second, but only while the view is still there", () => {
    const press = (id: string, view = before) => {
      toggleBoxAim(":all", id);
      const target = useCanvasAimStore.getState().pending?.target;
      takeAim(view);
      return target;
    };
    const box = { kind: "box", id: "a" };
    expect(press("a")).toEqual(box);
    expect(press("a")).toEqual({ kind: "view", view: before });
    expect(press("a")).toEqual(box);
    expect(press("b")).toEqual({ kind: "box", id: "b" });
    expect(press("a")).toEqual(box);
    forgetReturn();
    expect(press("a", { x: 7, y: 7, zoom: 1 })).toEqual(box);
    expect(press("a")).toEqual({ kind: "view", view: { x: 7, y: 7, zoom: 1 } });
  });

  it("has nothing to go back to without a search, or once the search is over", () => {
    requestAim(":all", { kind: "session", id: "a" });
    takeAim(before);
    returnFromAim(":all");
    expect(useCanvasAimStore.getState().pending).toBeNull();
    requestAim(":all", { kind: "projects", repos: ["shop"] }, { comeBack: true });
    takeAim(before);
    forgetReturn();
    returnFromAim(":all");
    expect(useCanvasAimStore.getState().pending).toBeNull();
  });
});
