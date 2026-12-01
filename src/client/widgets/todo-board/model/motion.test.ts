import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { cardMotion, STALE_MS } from "./motion";
import type { TodoSessionView } from "./sessions";
import type { SessionSummary } from "@/common/sessions/types";

const NOW = 10 * STALE_MS;

function summary(sessionId: string, updatedAt: number): SessionSummary {
  return {
    sessionId,
    title: sessionId,
    titleSource: "none",
    cwd: null,
    project: null,
    cwdExists: true,
    gitBranch: null,
    firstPrompt: null,
    lastPrompt: null,
    lastMessage: null,
    startedAt: null,
    updatedAt,
    sizeBytes: 0,
    origin: "human",
    bookmark: null,
  };
}

function view(id: string, agent: TodoSessionView["agent"], updatedAt: number | null = null): TodoSessionView {
  return { id, title: id, agent, summary: updatedAt === null ? null : summary(id, updatedAt) };
}

describe("cardMotion", () => {
  it("is nothing for a card with no sessions", () => {
    expect(cardMotion([], NOW)).toBeNull();
  });

  it("puts a session waiting on me ahead of one working", () => {
    const sessions = [
      view("a", agentCard({ id: "a", state: "working", stateSince: NOW })),
      view("b", agentCard({ id: "b", state: "done", stateSince: NOW })),
    ];
    expect(cardMotion(sessions, NOW)).toBe("mine");
  });

  it("is working while any session works", () => {
    expect(cardMotion([view("a", agentCard({ id: "a", state: "working", stateSince: NOW }))], NOW)).toBe("working");
  });

  it("drops 내 차례 when a person marked the session 쉬는 중", () => {
    const sessions = [view("a", agentCard({ id: "a", state: "done", stateSince: NOW, updatedAt: NOW }))];
    expect(cardMotion(sessions, NOW, () => "idle")).toBeNull();
  });

  it("is stale once nothing changed for more than 30 minutes", () => {
    const old = NOW - STALE_MS - 1;
    expect(cardMotion([view("a", agentCard({ id: "a", state: "idle", stateSince: old, updatedAt: old }))], NOW)).toBe("stale");
    expect(cardMotion([view("b", null, old)], NOW)).toBe("stale");
    expect(cardMotion([view("c", agentCard({ id: "c", state: "idle", stateSince: NOW - 1000, updatedAt: NOW - 1000 }))], NOW)).toBeNull();
  });
});
