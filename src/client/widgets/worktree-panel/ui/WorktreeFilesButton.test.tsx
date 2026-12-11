import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { gitGraphKeys } from "@/client/entities/git-graph";
import type { WorkingFile, WorkingTree } from "@/common/gitGraph/types";
import { WorktreeFilesButton } from "./WorktreeFilesButton";

function renderButtons(files: WorkingFile[]) {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData<WorkingTree>(gitGraphKeys.working("/r"), { headSha: "abc", files });
  render(
    <QueryClientProvider client={client}>
      <WorktreeFilesButton worktreePath="/r" size="header" />
    </QueryClientProvider>,
  );
  return open;
}

describe("WorktreeFilesButton", () => {
  it("is one button that opens the explorer window, with no count while nothing is uncommitted", () => {
    const open = renderButtons([]);
    fireEvent.click(screen.getByRole("button", { name: "파일 · 깃 그래프" }));
    expect(open).toHaveBeenCalledWith("/files?path=%2Fr", "_blank", "noopener");
  });

  it("counts each changed file once on the same button", () => {
    const open = renderButtons([
      { path: "src/a.ts", from: null, state: "staged", status: "M" },
      { path: "src/a.ts", from: null, state: "unstaged", status: "M" },
      { path: "notes.md", from: null, state: "untracked", status: "?" },
    ]);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "파일 · 깃 그래프 · 커밋 안 한 변경 2개" }));
    expect(open).toHaveBeenCalledWith("/files?path=%2Fr", "_blank", "noopener");
  });
});
