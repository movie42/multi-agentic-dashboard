// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { keepsWheel } from "./wheel";

const sized = (scrollHeight: number, clientHeight: number) => {
  const box = document.createElement("div");
  box.setAttribute("data-scroll-overflow", "");
  Object.defineProperty(box, "scrollHeight", { value: scrollHeight });
  Object.defineProperty(box, "clientHeight", { value: clientHeight });
  const inner = document.createElement("span");
  box.append(inner);
  return inner;
};

describe("keepsWheel", () => {
  it("leaves the wheel to a panel that always scrolls", () => {
    const panel = document.createElement("div");
    panel.setAttribute("data-scroll", "");
    const inner = document.createElement("span");
    panel.append(inner);
    expect(keepsWheel(inner)).toBe(true);
  });

  it("leaves the wheel to a memo only while its text overflows", () => {
    expect(keepsWheel(sized(400, 120))).toBe(true);
    expect(keepsWheel(sized(120, 120))).toBe(false);
  });

  // A scrolling box with no marker, like a sia's description: overflow auto, 400px of text in 120px.
  const scrolling = (scrollTop: number) => {
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    Object.defineProperty(box, "scrollHeight", { value: 400 });
    Object.defineProperty(box, "clientHeight", { value: 120 });
    box.scrollTop = scrollTop;
    const inner = document.createElement("p");
    box.append(inner);
    document.body.append(box);
    return inner;
  };

  it("leaves the wheel to any box that can still scroll that way, marked or not", () => {
    expect(keepsWheel(scrolling(0), { x: 0, y: 40 })).toBe(true);
    expect(keepsWheel(scrolling(100), { x: 0, y: -40 })).toBe(true);
  });

  it("pans the canvas once the box is at its end in that direction", () => {
    expect(keepsWheel(scrolling(0), { x: 0, y: -40 })).toBe(false);
    expect(keepsWheel(scrolling(280), { x: 0, y: 40 })).toBe(false);
  });

  it("pans the canvas everywhere else", () => {
    expect(keepsWheel(document.createElement("div"))).toBe(false);
    expect(keepsWheel(null)).toBe(false);
  });
});
