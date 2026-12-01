import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardSnapshot } from "@/common/board/types";
import { closePalette } from "../model/paletteStore";
import { CommandPalette, type PalettePage } from "./CommandPalette";
import { QuickMenuButton } from "./QuickMenuButton";

vi.mock("@/client/entities/project-commands", () => ({ useAllProjectCommands: () => new Map(), requestCommandManage: vi.fn(), requestCommandRun: vi.fn() }));

const board: BoardSnapshot = { fetchedAt: 0, projects: [], worktrees: [], agents: [], features: [] };
const none = { needsInput: 0, needsMe: 0, working: 0 };

function pages(run: (key: string) => void): PalettePage[] {
  return [
    { key: "all", label: "전체", active: true, counts: { needsInput: 0, needsMe: 2, working: 0 }, run: () => run("all") },
    { key: "sessions", label: "지난 세션", active: false, counts: none, run: () => run("sessions") },
    { key: "todo", label: "할일", active: false, counts: none, run: () => run("todo") },
    { key: "bot", label: "sia", active: false, counts: { needsInput: 0, needsMe: 1, working: 3 }, run: () => run("bot") },
    { key: "diff", label: "변경", active: false, counts: none, run: () => run("diff") },
  ];
}

afterEach(() => act(() => closePalette()));

describe("quick menu", () => {
  it("opens from its button, which carries the waiting dot and total", async () => {
    const run = vi.fn();
    render(
      <>
        <QuickMenuButton counts={{ needsInput: 0, needsMe: 3, working: 3 }} />
        <CommandPalette board={board} pages={pages(run)} onSelectRepo={vi.fn()} onSelectWorktree={vi.fn()} />
      </>,
    );
    const button = screen.getByRole("button", { name: /퀵메뉴/ });
    expect(within(button).getByText("3", { selector: "[data-needs-me]" })).toBeTruthy();
    await userEvent.click(button);
    expect(screen.getByRole("dialog", { name: "퀵메뉴" })).toBeTruthy();
  });

  it("lists the five screens first with their counts, and opens the one picked", async () => {
    const run = vi.fn();
    render(<CommandPalette board={board} pages={pages(run)} onSelectRepo={vi.fn()} onSelectWorktree={vi.fn()} />);
    await userEvent.keyboard("{Meta>}k{/Meta}");
    const rows = screen.getAllByRole("button").slice(0, 5);
    ["전체", "지난 세션", "할일", "sia", "변경"].forEach((label, index) => expect(within(rows[index]!).getByText(label)).toBeTruthy());
    const sia = screen.getAllByRole("button")[3]!;
    expect(within(sia).getByText("1", { selector: "[data-needs-me]" })).toBeTruthy();
    expect(within(sia).getByText("3", { selector: "[data-working]" })).toBeTruthy();
    await userEvent.click(sia);
    expect(run).toHaveBeenCalledWith("bot");
  });
});
