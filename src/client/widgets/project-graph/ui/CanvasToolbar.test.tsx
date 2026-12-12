import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanvasToolbar } from "./CanvasToolbar";

const setup = (tool: Parameters<typeof CanvasToolbar>[0]["tool"] = "select") => {
  const onTool = vi.fn();
  const onZoom = vi.fn();
  render(<CanvasToolbar tool={tool} zoom={1} onTool={onTool} onZoomIn={onZoom} onZoomOut={onZoom} onFit={onZoom} sia={<button type="button">시아</button>} view={<button type="button">보기</button>} />);
  return { onTool, onZoom };
};

describe("CanvasToolbar", () => {
  it("lays every tool out in one bar of four groups", () => {
    setup();
    expect(screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual(["포인터", "에이전트", "그리기", "보기와 확대"]);
    expect(screen.getByRole("radio", { name: "에이전트" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "비밀 값" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "섹션" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "시아" })).toBeTruthy();
  });

  it("picks a tool, and a second press on a drawing tool goes back to the pointer", () => {
    const { onTool } = setup("section");
    fireEvent.click(screen.getByRole("radio", { name: "에이전트" }));
    expect(onTool).toHaveBeenLastCalledWith("agent");
    fireEvent.click(screen.getByRole("radio", { name: "섹션" }));
    expect(onTool).toHaveBeenLastCalledWith("select");
  });
});
