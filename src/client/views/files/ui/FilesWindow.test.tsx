import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { IntentDiffQuery } from "@/client/entities/intent-diff";
import { FilesWindow } from "./FilesWindow";

vi.mock("@/client/widgets/git-graph", () => ({
  GitGraphView: ({ worktreePath }: { worktreePath: string }) => <p data-testid="graph">{`graph=${worktreePath}`}</p>,
}));

vi.mock("@/client/widgets/intent-diff", () => ({
  IntentDiffView: ({ query }: { query: IntentDiffQuery }) => <p data-testid="reading">{`base=${query.base ?? "branch-root"}`}</p>,
}));

function renderWindow(range: "working" | "branch", view: "files" | "changes" = "changes") {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FilesWindow worktreePath="/r" view={view} range={range} />
    </QueryClientProvider>,
  );
}

describe("FilesWindow '변경' side", () => {
  it("reads 커밋 안 한 변경 against HEAD", () => {
    renderWindow("working");
    expect(screen.getByTestId("reading").textContent).toBe("base=HEAD");
  });

  it("redraws '변경 읽기' for the range picked: 브랜치 전체 reads from where the branch left its root", () => {
    renderWindow("working");
    fireEvent.click(screen.getByRole("button", { name: "브랜치 전체" }));
    expect(screen.getByTestId("reading").textContent).toBe("base=branch-root");
    fireEvent.click(screen.getByRole("button", { name: "커밋 안 한 변경" }));
    expect(screen.getByTestId("reading").textContent).toBe("base=HEAD");
  });
});

describe("FilesWindow '파일' side", () => {
  it("opens on the worktree's git graph as a tab that cannot be closed", () => {
    renderWindow("working", "files");
    const tab = screen.getByRole("tab", { name: /깃 그래프/ });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("graph").textContent).toBe("graph=/r");
    expect(screen.queryByRole("button", { name: "깃 그래프 닫기" })).toBeNull();
  });
});
