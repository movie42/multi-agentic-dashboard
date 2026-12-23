import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postAction, readVoice, toggleVoice, uploadAttachment } from "@/client/shared/api/actions";
import { useToastStore } from "@/client/shared/model/toastStore";
import { QuickReply } from "./QuickReply";

vi.mock("@/client/shared/api/actions", () => ({ postAction: vi.fn(), uploadAttachment: vi.fn(), toggleVoice: vi.fn(), readVoice: vi.fn() }));

const post = vi.mocked(postAction);
const toggle = vi.mocked(toggleVoice);
const read = vi.mocked(readVoice);
const upload = vi.mocked(uploadAttachment);

function boxText(): string {
  const view = EditorView.findFromDOM(screen.getByRole("textbox"));
  if (!view) throw new Error("editor missing");
  return view.state.doc.toString();
}

beforeEach(() => {
  post.mockReset();
  toggle.mockReset();
  read.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  window.localStorage.clear();
  useToastStore.setState({ toasts: [] });
});

describe("QuickReply", () => {
  it("stops the running turn from the 멈추기 button and from Esc, only while working", async () => {
    post.mockResolvedValue();
    const { rerender } = render(<QuickReply terminalHandle="term-1" working={false} />);
    expect(screen.queryByRole("button", { name: "멈추기" })).toBeNull();
    rerender(<QuickReply terminalHandle="term-1" working />);
    await userEvent.click(screen.getByRole("button", { name: "멈추기" }));
    expect(post).toHaveBeenLastCalledWith({ type: "interrupt-session", terminalHandle: "term-1" });
    await userEvent.type(screen.getByRole("textbox"), "{Escape}");
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "send-prompt" }));
  });

  it("sends the transcript straight away when 보내기 is pressed while recording", async () => {
    post.mockResolvedValue();
    read.mockResolvedValue({ recording: true, transcript: "" });
    toggle.mockResolvedValueOnce({ recording: true }).mockResolvedValueOnce({ recording: false, transcript: "테스트 돌려줘" });
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.click(screen.getByRole("button", { name: /음성으로 말하기/ }));
    await screen.findByRole("button", { name: /듣는 중/ });
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(await screen.findByText("보냈어요. 상태가 곧 바뀌어요.")).toBeTruthy();
    expect(post).toHaveBeenCalledWith({ type: "send-prompt", terminalHandle: "term-1", text: "테스트 돌려줘" });
  });

  it("keeps the words in the box when sending them straight from a recording fails", async () => {
    post.mockRejectedValue(new Error("끊겼어요"));
    read.mockResolvedValue({ recording: true, transcript: "" });
    toggle.mockResolvedValueOnce({ recording: true }).mockResolvedValueOnce({ recording: false, transcript: "길게 말한 글" });
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.click(screen.getByRole("button", { name: /음성으로 말하기/ }));
    await screen.findByRole("button", { name: /듣는 중/ });
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    await waitFor(() => expect(boxText()).toBe("길게 말한 글"));
  });

  it("fills the box instead of sending when the mic is pressed again", async () => {
    read.mockResolvedValue({ recording: true, transcript: "" });
    toggle.mockResolvedValueOnce({ recording: true }).mockResolvedValueOnce({ recording: false, transcript: "고쳐줘" });
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.click(screen.getByRole("button", { name: /음성으로 말하기/ }));
    await userEvent.click(await screen.findByRole("button", { name: /듣는 중/ }));
    await screen.findByRole("button", { name: /음성으로 말하기/ });
    expect(boxText()).toBe("고쳐줘");
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps the words when the recording ends by itself, and says why", async () => {
    toggle.mockResolvedValueOnce({ recording: true });
    read.mockResolvedValue({ recording: false, transcript: "끊기기 전 말", notice: "음성 입력이 멈췄어요" });
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.click(screen.getByRole("button", { name: /음성으로 말하기/ }));
    await waitFor(() => expect(boxText()).toBe("끊기기 전 말"));
    expect(screen.getByRole("button", { name: /음성으로 말하기/ })).toBeTruthy();
    expect(useToastStore.getState().toasts).toMatchObject([{ message: "음성 입력이 멈췄어요" }]);
  });

  it("keeps the words heard so far when stopping fails", async () => {
    read.mockResolvedValue({ recording: true, transcript: "여기까지 말했어요" });
    toggle.mockResolvedValueOnce({ recording: true }).mockRejectedValueOnce(new Error("연결 끊김"));
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.click(screen.getByRole("button", { name: /음성으로 말하기/ }));
    await screen.findByText("여기까지 말했어요");
    await userEvent.click(screen.getByRole("button", { name: /듣는 중/ }));
    await waitFor(() => expect(boxText()).toBe("여기까지 말했어요"));
  });

  it("stops the microphone when it leaves the screen and saves the words to the draft", async () => {
    read.mockResolvedValue({ recording: true, transcript: "" });
    toggle.mockResolvedValueOnce({ recording: true }).mockResolvedValueOnce({ recording: false, transcript: "떠나기 전 말" });
    const { unmount } = render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.click(screen.getByRole("button", { name: /음성으로 말하기/ }));
    await screen.findByRole("button", { name: /듣는 중/ });
    unmount();
    expect(toggle).toHaveBeenLastCalledWith("term-1", "stop");
    await waitFor(() => expect(window.localStorage.getItem("quick-reply-draft:term-1")).toBe("떠나기 전 말"));
  });

  it("sends the text, clears the box and says it was sent", async () => {
    post.mockResolvedValue();
    render(<QuickReply terminalHandle="term-1" working={false} />);
    const box = screen.getByRole("textbox");
    await userEvent.type(box, "계속해");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(post).toHaveBeenCalledWith({ type: "send-prompt", terminalHandle: "term-1", text: "계속해" });
    expect(await screen.findByText("보냈어요. 상태가 곧 바뀌어요.")).toBeTruthy();
    expect(boxText()).toBe("");
  });

  it("shows the failure inline and as a toast", async () => {
    post.mockRejectedValue(new Error("터미널을 찾을 수 없어요"));
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.type(screen.getByRole("textbox"), "계속해");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(await screen.findByText("못 보냈어요: 터미널을 찾을 수 없어요")).toBeTruthy();
    expect(useToastStore.getState().toasts).toMatchObject([{ tone: "error", message: "터미널을 찾을 수 없어요" }]);
    expect(console.error).toHaveBeenCalledWith("[quick-reply]", "터미널을 찾을 수 없어요", {}, expect.any(Error));
    expect(boxText()).toBe("계속해");
  });

  it("ignores a second click while the first send is in flight", async () => {
    const request = Promise.withResolvers<void>();
    post.mockReturnValue(request.promise);
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.type(screen.getByRole("textbox"), "계속해");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    const button = await screen.findByRole("button", { name: "보내는 중" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(button);
    await userEvent.type(screen.getByRole("textbox"), "{Enter}");
    expect(post).toHaveBeenCalledTimes(1);
    request.resolve();
    expect(await screen.findByText("보냈어요. 상태가 곧 바뀌어요.")).toBeTruthy();
  });

  it("hides the last result once the text changes", async () => {
    post.mockResolvedValue();
    render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.type(screen.getByRole("textbox"), "계속해{Enter}");
    expect(await screen.findByText("보냈어요. 상태가 곧 바뀌어요.")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox"), "a");
    expect(screen.queryByText("보냈어요. 상태가 곧 바뀌어요.")).toBeNull();
  });

  it("keeps an unsent draft per terminal across a remount", async () => {
    const { unmount } = render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.type(screen.getByRole("textbox"), "아직 안 보냄");
    unmount();

    render(<QuickReply terminalHandle="term-1" working={false} />);
    expect(boxText()).toBe("아직 안 보냄");
  });

  it("drops the stored draft once the message is sent", async () => {
    post.mockResolvedValue();
    const { unmount } = render(<QuickReply terminalHandle="term-1" working={false} />);
    await userEvent.type(screen.getByRole("textbox"), "계속해{Enter}");
    expect(await screen.findByText("보냈어요. 상태가 곧 바뀌어요.")).toBeTruthy();
    unmount();

    render(<QuickReply terminalHandle="term-1" working={false} />);
    expect(boxText()).toBe("");
  });

  it("shows a pasted screenshot inside the box where it was pasted, and sends its path there", async () => {
    post.mockResolvedValue();
    upload.mockResolvedValue("/tmp/agent-control/attachments/0f8fad5b-d9cb-469f-a165-70867728950e/shot.png");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:shot", revokeObjectURL: () => undefined }));
    render(<QuickReply terminalHandle="term-1" working={false} />);
    const box = screen.getByRole("textbox");
    await userEvent.type(box, "이 화면");
    fireEvent.paste(box, { clipboardData: { files: [new File(["x"], "shot.png", { type: "image/png" })], types: ["Files"], getData: () => "" } });
    await waitFor(() => expect(within(box).queryByRole("img", { name: "shot.png" })).not.toBeNull());
    await waitFor(() => expect((screen.getByRole("button", { name: "보내기" }) as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(post).toHaveBeenCalledWith({
      type: "send-prompt",
      terminalHandle: "term-1",
      text: "이 화면 /tmp/agent-control/attachments/0f8fad5b-d9cb-469f-a165-70867728950e/shot.png",
    });
  });
});
