import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AGENT_SHAPES, DEFAULT_ROLES } from "@/common/roles/roles";
import type { SketchAgent } from "@/common/sketch/types";
import { agentCard } from "../../../../../test/fixtures";
import { AgentShape, type CanvasAgentContext } from "./AgentShape";

const agent = (overrides: Partial<SketchAgent> = {}): SketchAgent => ({
  kind: "agent", id: "a", x: 0, y: 0, w: 200, h: 140, color: "ink", shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null, cwd: "/repo", ...overrides,
});

const context = (overrides: Partial<CanvasAgentContext> = {}): CanvasAgentContext => ({
  roles: DEFAULT_ROLES,
  sessionOf: () => undefined,
  folders: [{ path: "/repo", name: "repo" }],
  folderOf: () => null,
  onStart: vi.fn(),
  onFolder: vi.fn(),
  onOpen: vi.fn(),
  onResend: vi.fn(),
  onHandoff: vi.fn(),
  ...overrides,
});

const TINT = { stroke: "stroke-fg", fill: "fill-tint-2" };

const draw = (item: SketchAgent, agents: CanvasAgentContext, editing = false) =>
  render(
    <svg>
      <AgentShape item={item} agents={agents} editing={editing} onPrompt={vi.fn()} tint={TINT} />
    </svg>,
  );

describe("AgentShape", () => {
  it("draws each of the shapes, so the shape tells the role", () => {
    const { container } = render(
      <svg>
        {AGENT_SHAPES.map((shape) => (
          <AgentShape key={shape} item={agent({ id: shape, shape })} agents={context()} editing={false} onPrompt={vi.fn()} tint={TINT} />
        ))}
      </svg>,
    );
    expect([...container.querySelectorAll("[data-shape]")].map((node) => node.getAttribute("data-shape"))).toEqual([...AGENT_SHAPES]);
    expect(screen.getAllByText("테스트 · QA").length).toBe(1);
  });

  it("starts the agent with what was typed when Enter is pressed", () => {
    const agents = context();
    draw(agent(), agents, true);
    const box = screen.getByRole("textbox", { name: "에이전트에게 맡길 일" });
    fireEvent.change(box, { target: { value: "결제 버그 고치기" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(agents.onStart).toHaveBeenCalledWith("a", "결제 버그 고치기");
  });

  it("asks for a folder when the agent sits outside every worktree", () => {
    const agents = context();
    draw(agent({ cwd: null }), agents, true);
    fireEvent.change(screen.getByRole("combobox", { name: "작업 폴더" }), { target: { value: "/repo" } });
    expect(agents.onFolder).toHaveBeenCalledWith("a", "/repo");
  });

  it("shows the running session's state, title and last words inside the shape", () => {
    const card = agentCard({ id: "s1", title: "결제 고치기", lastMessage: "테스트를 돌리는 중이에요" });
    draw(agent({ sessionId: "s1", shape: "diamond" }), context({ sessionOf: () => ({ id: "s1", kind: "session", agent: card }) }));
    expect(screen.getByText("결제 고치기")).toBeTruthy();
    expect(screen.getByText("테스트를 돌리는 중이에요")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
