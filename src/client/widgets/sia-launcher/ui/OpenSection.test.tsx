import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { worktreeSummary } from "../../../../../test/fixtures";
import { OpenSection } from "./OpenSection";

const main = worktreeSummary({ worktreeId: "main", name: "main", path: "/p/main" });
const feat = worktreeSummary({ worktreeId: "feat", name: "feat-a", path: "/p/feat" });

function setup(target: typeof main | null) {
  const props = { worktrees: [main, feat], target, onNewSession: vi.fn(), onOpenTerminal: vi.fn(), onConductor: vi.fn(), onDone: vi.fn() };
  render(<OpenSection {...props} />);
  return props;
}

describe("OpenSection", () => {
  it("opens straight in the worktree in view", () => {
    const props = setup(feat);
    fireEvent.click(screen.getByRole("menuitem", { name: /터미널/ }));
    expect(props.onOpenTerminal).toHaveBeenCalledWith(feat);
    expect(props.onDone).toHaveBeenCalled();
  });

  it("asks for the worktree first when none is in view", () => {
    const props = setup(null);
    fireEvent.click(screen.getByRole("menuitem", { name: /새 세션/ }));
    expect(props.onNewSession).not.toHaveBeenCalled();
    expect(screen.getByText("어느 워크트리에서 열까요?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /feat-a/ }));
    expect(props.onNewSession).toHaveBeenCalledWith(feat);
    expect(props.onDone).toHaveBeenCalled();
  });

  it("takes N, T and C as keys", () => {
    const props = setup(main);
    fireEvent.keyDown(window, { key: "c", code: "KeyC" });
    expect(props.onConductor).toHaveBeenCalledWith(main);
  });
});
