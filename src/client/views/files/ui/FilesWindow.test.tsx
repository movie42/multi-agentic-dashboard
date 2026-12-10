import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { IntentDiffQuery } from "@/client/entities/intent-diff";
import { FilesWindow } from "./FilesWindow";

vi.mock("@/client/widgets/intent-diff", () => ({
  IntentDiffView: ({ query }: { query: IntentDiffQuery }) => <p data-testid="reading">{`base=${query.base ?? "branch-root"}`}</p>,
}));

function renderWindow(range: "working" | "branch") {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FilesWindow worktreePath="/r" view="changes" range={range} />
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
