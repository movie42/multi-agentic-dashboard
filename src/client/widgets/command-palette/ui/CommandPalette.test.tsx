import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardSnapshot } from "@/common/board/types";
import { CLOSE_EVENT, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { agentCard, worktreeSummary } from "../../../../../test/fixtures";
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

  it("closes on ⌘W instead of the window", async () => {
    renderHook(() => useCloseShortcut());
    render(<CommandPalette board={board} pages={pages(vi.fn())} onSelectRepo={vi.fn()} onSelectWorktree={vi.fn()} />);
    await userEvent.keyboard("{Meta>}k{/Meta}");
    let unclaimed = true;
    act(() => {
      unclaimed = window.dispatchEvent(new Event(CLOSE_EVENT, { cancelable: true }));
    });
    expect(unclaimed).toBe(false);
    expect(screen.queryByRole("dialog", { name: "퀵메뉴" })).toBeNull();
  });
});

describe("quick menu: terminals and sessions", () => {
  const main = worktreeSummary({ worktreeId: "main", name: "main", path: "/p/main", repo: "shop" });
  const feat = worktreeSummary({ worktreeId: "feat", name: "feat-a", path: "/p/feat", repo: "shop" });
  const conductor = agentCard({
    id: "c",
    title: "지휘자",
    worktreeId: "main",
    orchestration: { conductor: { scope: { kind: "project", root: "/p/shop", paths: [], projects: ["/p/shop"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null }, parentId: null, links: [] },
  });
  const terminal = agentCard({ id: "t", agentType: "shell", title: "pnpm dev", worktreeId: "feat", worktreeName: "feat-a", repo: "shop", parentId: "c" });
  const withShells: BoardSnapshot = { ...board, worktrees: [main, feat], agents: [conductor, terminal] };
  const actions = { onOpenTerminal: vi.fn(), onNewSession: vi.fn(), onFocusSession: vi.fn() };

  it("lists 터미널 열기 per worktree, the one in view first, and opens it there", async () => {
    render(<CommandPalette board={withShells} pages={pages(vi.fn())} onSelectRepo={vi.fn()} onSelectWorktree={vi.fn()} currentWorktreeId="feat" {...actions} />);
    await userEvent.keyboard("{Meta>}k{/Meta}");
    await userEvent.keyboard("터미널 열기");
    const rows = screen.getAllByRole("button").filter((row) => row.textContent?.includes("터미널 열기"));
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("feat-a"), expect.stringContaining("main")]);
    await userEvent.click(rows[0]!);
    expect(actions.onOpenTerminal).toHaveBeenCalledWith(feat);
  });

  it("goes straight to an open terminal and says who opened it", async () => {
    render(<CommandPalette board={withShells} pages={pages(vi.fn())} onSelectRepo={vi.fn()} onSelectWorktree={vi.fn()} currentWorktreeId={null} {...actions} />);
    await userEvent.keyboard("{Meta>}k{/Meta}");
    await userEvent.keyboard("pnpm");
    const row = screen.getByRole("button", { name: /pnpm dev/ });
    expect(row.textContent).toContain("지휘자가 열었어요");
    await userEvent.click(row);
    expect(actions.onFocusSession).toHaveBeenCalledWith(terminal);
  });

  it("opens a new session in a worktree", async () => {
    render(<CommandPalette board={withShells} pages={pages(vi.fn())} onSelectRepo={vi.fn()} onSelectWorktree={vi.fn()} currentWorktreeId={null} {...actions} />);
    await userEvent.keyboard("{Meta>}k{/Meta}");
    await userEvent.keyboard("main 새 세션");
    await userEvent.click(screen.getByRole("button", { name: /main · 새 세션/ }));
    expect(actions.onNewSession).toHaveBeenCalledWith(main);
  });
});
