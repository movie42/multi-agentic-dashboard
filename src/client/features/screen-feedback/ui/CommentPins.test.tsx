import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ScreenComment } from "@/common/sketch/types";
import { CommentPins } from "./CommentPins";

const frame = { path: "/data/a.jpg", width: 1000, height: 2000 };
const saved: ScreenComment = { id: "c1", frame, x: 0.25, y: 0.5, w: 0, h: 0, text: "버튼을 키워 주세요", sent: true };

function show(comments: ScreenComment[] = [], interactive = true) {
  const onSave = vi.fn();
  const onRemove = vi.fn();
  const onCanvas = vi.fn();
  render(
    <div onPointerDown={onCanvas}>
      <CommentPins frame={frame} comments={comments} interactive={interactive} onSave={onSave} onRemove={onRemove} />
    </div>,
  );
  const surface = screen.getByTestId("comment-surface");
  // Drawn at a tenth of its size, away from the window's corner.
  surface.getBoundingClientRect = () => new DOMRect(50, 20, 100, 200);
  return { onSave, onRemove, onCanvas, surface };
}

const press = (surface: HTMLElement, from: [number, number], to = from) => {
  fireEvent.pointerDown(surface, { button: 0, clientX: from[0], clientY: from[1], pointerId: 1 });
  fireEvent.pointerMove(surface, { clientX: to[0], clientY: to[1], pointerId: 1 });
  fireEvent.pointerUp(surface, { clientX: to[0], clientY: to[1], pointerId: 1 });
};
const write = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "코멘트" }), { target: { value: text } });

describe("CommentPins", () => {
  it("saves a point comment where the screen was pressed, and the canvas does not see the press", () => {
    const { surface, onSave, onCanvas } = show();
    press(surface, [75, 120]);
    write("글자가 잘려요");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ frame, x: 0.25, y: 0.5, w: 0, h: 0, text: "글자가 잘려요", sent: false }));
    expect(onCanvas).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("saves an area comment where the screen was dragged", () => {
    const { surface, onSave } = show();
    press(surface, [75, 120], [125, 170]);
    write("간격이 좁아요");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }));
  });

  it("does not save on the Enter that ends Korean composition", () => {
    const { surface, onSave } = show();
    press(surface, [75, 120]);
    write("간격");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", isComposing: true });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("opens a comment from its pin to change or delete it", () => {
    const { onSave, onRemove } = show([saved]);
    fireEvent.click(screen.getByRole("button", { name: "코멘트 1 보냄" }));
    expect(screen.getByRole("textbox")).toHaveProperty("value", "버튼을 키워 주세요");
    write("색도 바꿔 주세요");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSave).toHaveBeenCalledWith({ ...saved, text: "색도 바꿔 주세요" });
    fireEvent.click(screen.getByRole("button", { name: "코멘트 1 보냄" }));
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(onRemove).toHaveBeenCalledWith("c1");
  });

  it("draws only this frozen screen's pins, numbered among all of the screen's comments", () => {
    show([{ ...saved, id: "c0", frame: { ...frame, path: "/data/older.jpg" } }, saved]);
    expect(screen.getAllByRole("button").map((pin) => pin.getAttribute("aria-label"))).toEqual(["코멘트 2 보냄"]);
  });

  it("leaves presses to the canvas while another tool is on", () => {
    const { surface, onCanvas } = show([], false);
    press(surface, [75, 120]);
    expect(onCanvas).toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
