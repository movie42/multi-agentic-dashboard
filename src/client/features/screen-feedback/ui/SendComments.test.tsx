import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ScreenComment } from "@/common/sketch/types";
import { SendComments } from "./SendComments";

const postAction = vi.hoisted(() => vi.fn());
vi.mock("@/client/shared/api/actions", async (original) => ({ ...(await original<object>()), postAction }));
vi.mock("../model/cropComment", () => ({ cropComment: async (comment: ScreenComment) => `/data/${comment.id}-crop.jpg` }));

const frame = { path: "/data/a.jpg", width: 1000, height: 2000 };
const fresh: ScreenComment = { id: "c1", frame, x: 0.5, y: 0.5, w: 0, h: 0, text: "글자가 잘려요", sent: false };
const old: ScreenComment = { ...fresh, id: "c0", text: "지난번에 보낸 글", sent: true };

function show(comments = [old, fresh], receiver: string | null = "session-1") {
  const onSent = vi.fn();
  render(<SendComments device="iPhone 18 Pro" comments={comments} receiver={receiver} task="로그인 화면 고치기" onSent={onSent} />);
  return onSent;
}

beforeEach(() => {
  postAction.mockReset().mockResolvedValue(undefined);
});

it("sends only the unsent comments, in one message, and reports them sent", async () => {
  const onSent = show();
  fireEvent.click(screen.getByRole("button", { name: "코멘트 1개 보내기" }));
  await waitFor(() => expect(onSent).toHaveBeenCalledWith([fresh]));
  expect(postAction).toHaveBeenCalledTimes(1);
  const [action] = postAction.mock.calls[0] ?? [];
  expect(action).toMatchObject({ type: "send-prompt", terminalHandle: "session-1" });
  expect(action.text).toContain("글자가 잘려요");
  expect(action.text).toContain("/data/c1-crop.jpg");
  expect(action.text).toContain("로그인 화면 고치기");
  expect(action.text).not.toContain("지난번에 보낸 글");
});

it("sends once when pressed twice", async () => {
  const onSent = show();
  const button = screen.getByRole("button");
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(onSent).toHaveBeenCalled());
  expect(postAction).toHaveBeenCalledTimes(1);
});

it("keeps the comments unsent and says so when sending fails", async () => {
  postAction.mockRejectedValue(new Error("세션이 닫혔어요"));
  const onSent = show();
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText("보내지 못했어요: 세션이 닫혔어요")).toBeTruthy();
  expect(onSent).not.toHaveBeenCalled();
  expect(screen.getByRole("button")).toHaveProperty("disabled", false);
});

it("cannot send without a joined session, and says how to join one", () => {
  show([fresh], null);
  expect(screen.getByRole("button")).toHaveProperty("disabled", true);
  expect(screen.getByText("화살표로 세션을 이어 주세요")).toBeTruthy();
});

it("shows nothing when every comment was sent", () => {
  show([old]);
  expect(screen.queryByRole("button")).toBeNull();
});
