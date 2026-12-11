import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkingFile } from "@/common/gitGraph/types";
import { gitDecorations } from "@/client/features/browse-files";
import { FileTree } from "./FileTree";

const files: WorkingFile[] = [
  { path: "src/a.ts", from: null, state: "unstaged", status: "M" },
  { path: "src/b.ts", from: null, state: "staged", status: "A" },
  { path: "notes.md", from: null, state: "untracked", status: "?" },
];

function renderTree(overrides: Partial<React.ComponentProps<typeof FileTree>> = {}) {
  const props: React.ComponentProps<typeof FileTree> = {
    root: "/r",
    activeFile: null,
    agents: [],
    git: gitDecorations("/r", files),
    changedPaths: files.map((file) => file.path),
    changesOnly: true,
    onChangesOnly: vi.fn(),
    onOpen: vi.fn(),
    onOpenDiff: vi.fn(),
    onStage: vi.fn(),
    onCommitEdit: vi.fn(async () => true),
    onRemove: vi.fn(),
    onAskFile: vi.fn(),
    ...overrides,
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FileTree {...props} />
    </QueryClientProvider>,
  );
  return props;
}

describe("FileTree in '변경만'", () => {
  it("shows only changed files with their letters and the change count", () => {
    renderTree();
    const tree = screen.getByRole("tree", { name: "파일" });
    expect(within(tree).getAllByRole("treeitem").map((row) => row.textContent)).toEqual(["▸src", "a.tsM", "b.tsA", "notes.mdU"]);
    expect(screen.getByText("3개")).toBeTruthy();
  });

  it("stages an unstaged file, unstages a staged one, and opens a click as a diff", () => {
    const props = renderTree();
    fireEvent.click(screen.getByRole("button", { name: "a.ts 스테이지" }));
    expect(props.onStage).toHaveBeenCalledWith("/r/src/a.ts", "stage");
    fireEvent.click(screen.getByRole("button", { name: "b.ts 스테이지 취소" }));
    expect(props.onStage).toHaveBeenCalledWith("/r/src/b.ts", "unstage");
    expect(screen.queryByRole("button", { name: "b.ts 스테이지" })).toBeNull();
    fireEvent.click(screen.getByTitle("/r/notes.md"));
    expect(props.onOpenDiff).toHaveBeenCalledWith("/r/notes.md", true);
  });

  it("says so when nothing is uncommitted", () => {
    renderTree({ git: gitDecorations("/r", []), changedPaths: [] });
    expect(screen.getByText("커밋 안 한 변경이 없어요")).toBeTruthy();
  });
});

describe("FileTree menu", () => {
  it("asks the agent about a whole file from its right-click menu", () => {
    const props = renderTree();
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: /notes\.md/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /에이전트에게 묻기/ }));
    expect(props.onAskFile).toHaveBeenCalledWith("/r/notes.md");
  });
});
