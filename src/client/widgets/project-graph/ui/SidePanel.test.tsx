import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { buildGraph, type GraphEdge } from "../model/graph";
import { ConnectionList } from "./SidePanel";

const edge: GraphEdge = { id: "e", kind: "delegate", from: "a", to: "b", linkId: "l", paused: false, prompt: null, files: [] };

it("keeps the written text open when saving it fails, and closes it once it went through", async () => {
  const onAction = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<ConnectionList graph={buildGraph([], [], [])} edges={[edge]} focusId={null} editing onAction={onAction} />);
  await userEvent.type(screen.getByPlaceholderText("무엇을 맡길까요?"), "길게 말한 일");
  await userEvent.click(screen.getByRole("button", { name: "고쳐서 다시 보내기" }));
  await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
  expect(screen.getByDisplayValue("길게 말한 일")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "고쳐서 다시 보내기" }));
  await waitFor(() => expect(screen.queryByPlaceholderText("무엇을 맡길까요?")).toBeNull());
});

it("says what an arrow between two agents does, names it and cuts it", async () => {
  const line: GraphEdge = { id: "arrow:f", kind: "next", from: "i1", to: "i2", linkId: null, paused: false, prompt: null, files: [], flow: { arrowId: "f", name: null, fromSession: null, toSession: null } };
  const onCutArrow = vi.fn();
  const onNameArrow = vi.fn();
  render(<ConnectionList graph={buildGraph([], [], [])} edges={[line]} focusId={null} onAction={vi.fn()} onCutArrow={onCutArrow} onNameArrow={onNameArrow} />);
  expect(screen.getByText(/마지막 답을 뒤 에이전트에게 넘겨요/)).toBeTruthy();
  await userEvent.type(screen.getByRole("textbox", { name: "갈래 이름" }), "기록{Enter}");
  expect(onNameArrow).toHaveBeenCalledWith("f", "기록");
  await userEvent.click(screen.getByRole("button", { name: "끊기" }));
  expect(onCutArrow).toHaveBeenCalledWith("f");
});

describe("a simulator's line", () => {
  const line: GraphEdge = { id: "arrow:r", kind: "delegate", from: "sim", to: "b", linkId: null, paused: false, prompt: null, files: [], screen: { arrowId: "r", device: "iPhone Duo", takesTask: true } };
  const show = (edge: GraphEdge, onSendScreenTask = vi.fn<(arrowId: string, task: string) => Promise<boolean>>().mockResolvedValue(true)) => {
    const onCutArrow = vi.fn();
    render(<ConnectionList graph={buildGraph([], [], [])} edges={[edge]} focusId={null} editing onAction={vi.fn()} onCutArrow={onCutArrow} onSendScreenTask={onSendScreenTask} />);
    return { onCutArrow, onSendScreenTask };
  };

  it("hands over the work written on it, and keeps the words when that fails", async () => {
    const { onSendScreenTask } = show(line, vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true));
    await userEvent.type(screen.getByPlaceholderText("무엇을 맡길까요?"), "로그인 화면 고치기");
    await userEvent.click(screen.getByRole("button", { name: "맡기기" }));
    expect(onSendScreenTask).toHaveBeenCalledWith("r", "로그인 화면 고치기");
    expect(screen.getByDisplayValue("로그인 화면 고치기")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "맡기기" }));
    await waitFor(() => expect(screen.queryByPlaceholderText("무엇을 맡길까요?")).toBeNull());
  });

  it("can hand the same work over again, as after its end moved to another session", async () => {
    const { onSendScreenTask } = show({ ...line, prompt: "로그인 화면 고치기" });
    await userEvent.click(screen.getByRole("button", { name: "다시 보내기" }));
    expect(onSendScreenTask).toHaveBeenCalledWith("r", "로그인 화면 고치기");
  });

  it("takes no work for a terminal, where it would run as a command", () => {
    show({ ...line, screen: { arrowId: "r", device: "iPhone Duo", takesTask: false } });
    expect(screen.queryByPlaceholderText("무엇을 맡길까요?")).toBeNull();
    expect(screen.getByText("터미널이나 잠든 시아에게는 맡길 수 없어요. 선 끝을 세션으로 끌어 주세요.")).toBeTruthy();
  });

  it("is cut from its row", async () => {
    const { onCutArrow } = show(line);
    expect(screen.getByText("iPhone Duo → b")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "끊기" }));
    expect(onCutArrow).toHaveBeenCalledWith("r");
  });
});
