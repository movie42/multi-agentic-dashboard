import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ScreenCapture } from "@/common/sketch/types";
import { Captures } from "./Captures";

const postAction = vi.hoisted(() => vi.fn());
vi.mock("@/client/shared/api/actions", async (original) => ({ ...(await original<object>()), postAction }));

const movie: ScreenCapture = { id: "m1", kind: "video", path: "/kept/a/recording.mp4", at: new Date(2026, 11, 24, 10, 45).getTime(), seconds: 72, sent: false };
const picture: ScreenCapture = { id: "p1", kind: "image", path: "/kept/b/screen.jpg", at: new Date(2026, 11, 24, 10, 50).getTime(), sent: true };

function show(receiver: string | null = "session-1") {
  const onSent = vi.fn();
  const onRemove = vi.fn();
  render(<Captures device="iPhone Duo" captures={[movie, picture]} receiver={receiver} task="로그인 화면 고치기" onSent={onSent} onRemove={onRemove} />);
  return { onSent, onRemove };
}

beforeEach(() => {
  postAction.mockReset().mockResolvedValue(undefined);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ ok: true, scenes: [{ path: "/kept/a/scene-1.png", at: 0 }] }));
});

it("lists the newest first and plays a recording in place", () => {
  show();
  const rows = screen.getAllByRole("button", { name: /녹화|캡처/ });
  expect(rows.map((row) => row.textContent)).toEqual(["캡처10:50보냄", "녹화 1:1210:45"]);
  fireEvent.click(rows[1]!);
  expect(document.querySelector("video")?.getAttribute("src")).toContain(encodeURIComponent(movie.path));
});

it("sends a recording with its scenes and a note to the joined session", async () => {
  const { onSent } = show();
  fireEvent.click(screen.getByRole("button", { name: /녹화 1:12/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "같이 보낼 말" }), { target: { value: "버튼이 깜빡여요" } });
  fireEvent.click(screen.getByRole("button", { name: "세션에 보내기" }));
  await waitFor(() => expect(onSent).toHaveBeenCalledWith("m1"));
  const [action] = postAction.mock.calls[0] ?? [];
  expect(action).toMatchObject({ type: "send-prompt", terminalHandle: "session-1" });
  expect(action.text).toContain("버튼이 깜빡여요");
  expect(action.text).toContain("/kept/a/scene-1.png");
  expect(action.text).toContain("로그인 화면 고치기");
});

it("keeps it unsent and the words written when sending fails", async () => {
  postAction.mockRejectedValue(new Error("세션이 닫혔어요"));
  const { onSent } = show();
  fireEvent.click(screen.getByRole("button", { name: /녹화 1:12/ }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "버튼이 깜빡여요" } });
  fireEvent.click(screen.getByRole("button", { name: "세션에 보내기" }));
  expect(await screen.findByText("보내지 못했어요: 세션이 닫혔어요")).toBeTruthy();
  expect(screen.getByRole("textbox")).toHaveProperty("value", "버튼이 깜빡여요");
  expect(onSent).not.toHaveBeenCalled();
});

it("cannot send without a joined session, but removes from the list", () => {
  const { onRemove } = show(null);
  fireEvent.click(screen.getByRole("button", { name: /녹화 1:12/ }));
  expect(screen.getByRole("button", { name: "세션에 보내기" })).toHaveProperty("disabled", true);
  expect(screen.getByText("화살표로 세션을 이어 주세요")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "목록에서 지우기" }));
  expect(onRemove).toHaveBeenCalledWith("m1");
});
