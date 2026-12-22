import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StateChips } from "./StateChips";

const counts = { myTurn: 1, working: 3, paused: 0, waiting: 2, terminal: 2 };

describe("StateChips", () => {
  it("shows each chip with its count", () => {
    render(<StateChips sessions={6} counts={counts} on={[]} onToggle={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByRole("button", { name: "작업 중 3" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "대기 2" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "모두 보기" })).toBeNull();
  });

  it("marks the chips that are on and offers 모두 보기", () => {
    const onClear = vi.fn();
    render(<StateChips sessions={6} counts={counts} on={["working"]} onToggle={vi.fn()} onClear={onClear} />);
    expect(screen.getByRole("button", { name: "작업 중 3" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "내 차례 1" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "모두 보기" }));
    expect(onClear).toHaveBeenCalled();
  });

  it("toggles the chip that is pressed", () => {
    const onToggle = vi.fn();
    render(<StateChips sessions={6} counts={counts} on={[]} onToggle={onToggle} onClear={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "중단 0" }));
    expect(onToggle).toHaveBeenCalledWith("paused");
  });
});
