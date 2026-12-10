import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { gitGraphKeys } from "@/client/entities/git-graph";
import type { WorkingFile, WorkingTree } from "@/common/gitGraph/types";
import { WorktreeFileButtons } from "./WorktreeFileButtons";

function renderButtons(files: WorkingFile[]) {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData<WorkingTree>(gitGraphKeys.working("/r"), { headSha: "abc", files });
  render(
    <QueryClientProvider client={client}>
      <WorktreeFileButtons worktreePath="/r" size="header" />
    </QueryClientProvider>,
  );
  return open;
}

describe("WorktreeFileButtons", () => {
  it("shows no change button for a worktree with no uncommitted change", () => {
    renderButtons([]);
    expect(screen.queryByRole("button", { name: /커밋 안 한 변경/ })).toBeNull();
  });

  it("counts each changed file once and opens the window's 변경 side on 커밋 안 한 변경", () => {
    const open = renderButtons([
      { path: "src/a.ts", from: null, state: "staged", status: "M" },
      { path: "src/a.ts", from: null, state: "unstaged", status: "M" },
      { path: "notes.md", from: null, state: "untracked", status: "?" },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "커밋 안 한 변경 2개" }));
    expect(open).toHaveBeenCalledWith("/files?path=%2Fr&view=changes&range=working", "_blank", "noopener");
  });

  it("opens the explorer window from the file icon", () => {
    const open = renderButtons([]);
    fireEvent.click(screen.getByRole("button", { name: "파일 탐색기" }));
    expect(open).toHaveBeenCalledWith("/files?path=%2Fr", "_blank", "noopener");
  });
});
