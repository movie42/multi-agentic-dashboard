import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { NodeBox, nodeTitle } from "./NodeBox";

function renderBox() {
  const agent = agentCard({ id: "s", title: "주문 플로우 속도 개선", lastMessage: "COMP-482 주문 flow 첫 바퀴를 Maestro로 돌렸어요", model: "opus", effort: "medium" });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NodeBox
        node={{ id: "s", kind: "session", agent }}
        now={0}
        selected={false}
        workers={[]}
        extras={{ worktree: "chore/COMP-482-order-flow-speed", cards: [{ id: "c", key: "COMP-482", status: "할일" }] }}
      />
    </QueryClientProvider>,
  );
}

// A box keeps its height, so on the all-projects canvas its lines are more than fit. Only the last
// message may give way; every other line keeps its height, or the lines are drawn over each other.
describe("NodeBox lines in a full box", () => {
  it("never squeezes the title, the chips or the model line", () => {
    renderBox();
    const rows = [screen.getByText("주문 플로우 속도 개선"), screen.getByText("chore/COMP-482-order-flow-speed").parentElement!, screen.getByText(/^opus · medium/)];
    for (const row of rows) expect([row.textContent, row.className.split(" ").includes("shrink-0")]).toEqual([row.textContent, true]);
  });

  it("keeps the chips on one line, cut off where the box ends", () => {
    renderBox();
    const chips = screen.getByText("chore/COMP-482-order-flow-speed").parentElement!;
    expect(chips.className).not.toContain("flex-wrap");
    expect(chips.className).toContain("overflow-hidden");
  });

  it("lets the last message take only the room left, and drop out when there is none", () => {
    renderBox();
    const message = screen.getByText(/Maestro/);
    expect(message.className.split(" ")).toEqual(expect.arrayContaining(["min-h-0", "flex-1", "overflow-hidden"]));
  });
});

describe("nodeTitle", () => {
  const session = (title: string, titleSource: "ai" | "custom") => ({ id: "c", title, titleSource, bookmark: null });

  it("puts a name a person gave first, then the session's own title, then the first request", () => {
    expect(nodeTitle(agentCard({ title: "결제", session: session("AI 제목", "ai"), prompt: "요청" }))).toBe("결제");
    expect(nodeTitle(agentCard({ title: "결제", session: session("직접 지은 이름", "custom") }))).toBe("직접 지은 이름");
    expect(nodeTitle(agentCard({ title: null, session: session("AI 제목", "ai"), prompt: "요청" }))).toBe("AI 제목");
    expect(nodeTitle(agentCard({ title: null, session: null, prompt: "요청\n둘째 줄" }))).toBe("요청");
  });
});
