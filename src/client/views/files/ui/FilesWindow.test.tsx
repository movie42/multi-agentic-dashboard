import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useExplorerTabs } from "@/client/features/browse-files";
import type { GraphCommit, WorkingFile } from "@/common/gitGraph/types";
import { CLOSE_EVENT } from "@/client/shared/lib/closeLayers";
import { FilesWindow } from "./FilesWindow";

vi.mock("@/client/widgets/git-graph", () => ({
  GitGraphView: ({ worktreePath, onAskCommit }: { worktreePath: string; onAskCommit: (commit: GraphCommit) => void }) => (
    <div>
      <p data-testid="graph">{`graph=${worktreePath}`}</p>
      <button
        type="button"
        onClick={() => onAskCommit?.({ sha: "abcdef1234567890", parents: [], author: "", time: 0, subject: "feat b", refs: [{ kind: "branch", name: "feat/b", current: true }] })}
      >
        ask-commit
      </button>
    </div>
  ),
}));

vi.mock("@/client/widgets/intent-diff", async () => {
  const { AskBoardContext } = await import("@/client/features/ask-about-diff");
  const board = { threads: [], live: {}, ask: async () => {}, reload: () => {}, writerOf: () => null };
  return {
  ChangesReading: ({ children, initialRange }: { children: React.ReactNode; initialRange: string }) => (
    <AskBoardContext value={board}>
      <div data-testid="reading" data-range={initialRange}>
        {children}
      </div>
    </AskBoardContext>
  ),
  ChangesSidebar: ({ classic, onOpenDiff, onOpenItem }: { classic: React.ReactNode; onOpenDiff: (file: string) => void; onOpenItem: (key: string, title: string) => void }) => (
    <div>
      <button type="button" onClick={() => onOpenDiff("src/a.ts")}>
        side-diff
      </button>
      <button type="button" onClick={() => onOpenDiff("src/b.ts")}>
        side-diff-b
      </button>
      <button type="button" onClick={() => onOpenItem("item:P1-1", "P1-1 목록 계산")}>
        side-item
      </button>
      {classic}
    </div>
  ),
  ReadingItem: ({ itemKey }: { itemKey: string }) => <p data-testid="item">{itemKey}</p>,
  };
});

vi.mock("@/client/widgets/file-explorer/ui/DiffEditorTab", () => ({
  DiffEditorTab: ({ file, onSelectLines }: { file: string; onSelectLines?: (selection: { startLine: number; endLine: number; text: string }) => void }) => (
    <div>
      <p data-testid="diff">{`diff=${file}`}</p>
      <button type="button" onClick={() => onSelectLines?.({ startLine: 2, endLine: 3, text: "const b = 2;\nconst c = 3;" })}>
        drag-lines
      </button>
    </div>
  ),
}));

function renderWindow(view: "files" | "changes" | "graph", range: "working" | "branch" = "working", files: WorkingFile[] = []) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      url.startsWith("/api/git-graph/working?") ? Promise.resolve(Response.json({ ok: true, tree: { headSha: null, files } })) : new Promise(() => {}),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FilesWindow worktreePath="/r" view={view} range={range} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useExplorerTabs.setState({ tabs: [], active: null });
  window.sessionStorage.clear();
});

const EMPTY_HINT = "무엇이든 물어보세요. 지금 보는 화면이 저절로 붙어요.";

describe("FilesWindow activity bar", () => {
  it("opens without a git graph tab", () => {
    renderWindow("files");
    expect(screen.queryByRole("tab", { name: /깃 그래프/ })).toBeNull();
    expect(screen.queryByTestId("graph")).toBeNull();
  });

  it("shows the git graph from its icon, and the 파일 icon brings the tabs back", () => {
    renderWindow("files");
    fireEvent.click(screen.getByRole("button", { name: "깃 그래프" }));
    expect(screen.getByTestId("graph").textContent).toBe("graph=/r");
    fireEvent.click(screen.getByRole("button", { name: "파일" }));
    expect(screen.queryByTestId("graph")).toBeNull();
    expect(screen.getByRole("tablist")).toBeTruthy();
  });

  it("opens on the git graph for view=graph", () => {
    renderWindow("graph");
    expect(screen.getByTestId("graph").textContent).toBe("graph=/r");
  });
});

describe("FilesWindow '변경' view", () => {
  it("shows the changes in the sidebar without opening a tab", () => {
    renderWindow("changes");
    expect(screen.getByRole("button", { name: "side-diff" })).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toEqual([]);
  });

  it("opens a file's diff from the sidebar in a tab and keeps the sidebar", () => {
    renderWindow("changes");
    fireEvent.click(screen.getByRole("button", { name: "side-diff" }));
    expect(screen.getByRole("tab", { name: /a\.ts/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("diff").textContent).toBe("diff=/r/src/a.ts");
    expect(screen.getByRole("button", { name: "side-diff" })).toBeTruthy();
  });

  it("opens a plan item's reading in a tab titled with the item", () => {
    renderWindow("changes");
    fireEvent.click(screen.getByRole("button", { name: "side-item" }));
    expect(screen.getByRole("tab", { name: /P1-1 목록 계산/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("item").textContent).toBe("item:P1-1");
  });

  it("hands the range in the address to the reading", () => {
    renderWindow("changes", "branch");
    expect(screen.getByTestId("reading").getAttribute("data-range")).toBe("branch");
  });
});

describe("FilesWindow ⌘W", () => {
  const pressClose = () => {
    const event = new Event(CLOSE_EVENT, { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };

  it("closes the open tabs one at a time, then leaves the window to close", () => {
    renderWindow("changes");
    fireEvent.click(screen.getByRole("button", { name: "side-item" }));
    fireEvent.click(screen.getByRole("button", { name: "side-diff" }));
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(pressClose()).toBe(true);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(pressClose()).toBe(true);
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(pressClose()).toBe(false);
  });
});

describe("FilesWindow agent panel", () => {
  it("opens and closes from the header button", () => {
    renderWindow("files");
    expect(screen.queryByText(EMPTY_HINT)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "에이전트" }));
    expect(screen.getByText(EMPTY_HINT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "에이전트 패널 닫기" }));
    expect(screen.queryByText(EMPTY_HINT)).toBeNull();
  });

  it("opens from any view with ⌘E and puts the cursor in its input", () => {
    renderWindow("graph");
    fireEvent.keyDown(window, { code: "KeyE", key: "e", metaKey: true });
    expect(screen.getByText(EMPTY_HINT)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "에이전트에게 묻기" }));
  });

  it("opens a new conversation tab with ⌘⇧E", () => {
    renderWindow("files");
    fireEvent.keyDown(window, { code: "KeyE", key: "e", metaKey: true });
    expect(screen.getAllByRole("tab", { name: "새 대화" })).toHaveLength(1);
    fireEvent.keyDown(window, { code: "KeyE", key: "E", metaKey: true, shiftKey: true });
    expect(screen.getAllByRole("tab", { name: "새 대화" })).toHaveLength(2);
  });

  it("puts a commit asked about in the git graph on the panel, with no input of its own under the graph", () => {
    renderWindow("graph");
    expect(screen.queryByRole("region", { name: "에이전트에게 말하기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ask-commit" }));
    expect(screen.getByText("abcdef1 feat b")).toBeTruthy();
  });

  it("shows the lines dragged in an editor at the top of the panel", () => {
    renderWindow("changes");
    fireEvent.click(screen.getByRole("button", { name: "side-diff" }));
    fireEvent.click(screen.getByRole("button", { name: "에이전트" }));
    fireEvent.click(screen.getByRole("button", { name: "drag-lines" }));
    expect(screen.getByText("a.ts:2–3")).toBeTruthy();
    expect(screen.getByText(/const c = 3;/)).toBeTruthy();
  });

  it("keeps a drag for later without opening the closed panel", () => {
    renderWindow("changes");
    fireEvent.click(screen.getByRole("button", { name: "side-diff" }));
    fireEvent.click(screen.getByRole("button", { name: "drag-lines" }));
    expect(screen.queryByText("a.ts:2–3")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "에이전트" }));
    expect(screen.getByText("a.ts:2–3")).toBeTruthy();
  });

  it("keeps the lines dragged in two files, one card each", () => {
    renderWindow("changes");
    fireEvent.click(screen.getByRole("button", { name: "side-diff" }));
    fireEvent.click(screen.getByRole("button", { name: "drag-lines" }));
    fireEvent.click(screen.getByRole("button", { name: "side-diff-b" }));
    fireEvent.click(screen.getAllByRole("button", { name: "drag-lines" }).at(-1) as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "에이전트" }));
    expect(screen.getByText("a.ts:2–3")).toBeTruthy();
    expect(screen.getByText("b.ts:2–3")).toBeTruthy();
  });
});
