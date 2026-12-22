import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SessionSummary } from "@/common/sessions/types";
import { sessionListQueryOptions } from "@/client/entities/session";
import { SessionsPage } from "./SessionsPage";

function summary(sessionId: string, title: string, lineage: SessionSummary["lineage"]): SessionSummary {
  return {
    sessionId,
    title,
    titleSource: "custom",
    cwd: null,
    project: "repo",
    cwdExists: false,
    gitBranch: null,
    firstPrompt: null,
    lastPrompt: null,
    lastMessage: null,
    startedAt: null,
    updatedAt: 1,
    sizeBytes: 1,
    origin: "human",
    bookmark: null,
    ...(lineage ? { lineage } : {}),
  };
}

describe("SessionsPage handed-off sessions", () => {
  it("links the two sessions of a handoff both ways", () => {
    const client = new QueryClient();
    client.setQueryData(sessionListQueryOptions().queryKey, {
      scannedAt: 1,
      sessions: [summary("new-1", "이어서 한 세션", { previous: "old-1", next: null }), summary("old-1", "길어진 세션", { previous: null, next: "new-1" })],
    });
    render(
      <QueryClientProvider client={client}>
        <SessionsPage onAction={async () => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getAllByRole("button", { name: "이전 세션" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "다음 세션" }));
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "new-1");
  });
});
