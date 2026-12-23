import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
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
