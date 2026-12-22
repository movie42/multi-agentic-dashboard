import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import type { Attachment, DraftCursor } from "../lib/useAttachments";
import { PromptEditor } from "./PromptEditor";

const shot: Attachment = {
  id: "a",
  name: "shot.png",
  type: "image",
  token: "[Image #1]",
  previewUrl: "blob:shot",
  kind: "ready",
  path: "/tmp/agent-control/attachments/a/shot.png",
};

const spec: Attachment = { id: "b", name: "spec.pdf", type: "pdf", token: "[PDF #1]", previewUrl: null, kind: "uploading" };

function viewOf(container: HTMLElement): EditorView {
  const content = container.querySelector<HTMLElement>(".cm-content");
  const view = content && EditorView.findFromDOM(content);
  if (!view) throw new Error("editor missing");
  return view;
}

function setup(value: string, attachments: Attachment[] = []) {
  const props = { onChange: vi.fn(), onSubmit: vi.fn(), onRemove: vi.fn(), onFiles: vi.fn() };
  const result = render(<PromptEditor value={value} attachments={attachments} placeholder="빠른 답장" {...props} />);
  return { ...props, ...result, view: viewOf(result.container) };
}

describe("PromptEditor", () => {
  it("draws an image placeholder as its thumbnail where it stands in the text", () => {
    const { container } = setup("이 화면 [Image #1] 봐줘", [shot]);
    const image = screen.getByRole("img", { name: "shot.png" });
    expect(image.getAttribute("src")).toBe("blob:shot");
    expect(container.querySelector(".cm-content")?.textContent).toContain("이 화면");
    expect(container.querySelector(".cm-content")?.textContent).not.toContain("[Image #1]");
  });

  it("draws any other file as a chip with its name and upload state", () => {
    setup("[PDF #1] 읽어줘", [spec]);
    expect(screen.getByText("spec.pdf")).toBeTruthy();
    expect(screen.getByText("올리는 중")).toBeTruthy();
  });

  it("shows a failed upload on the widget", () => {
    setup("[Image #1]", [{ ...shot, kind: "error", message: "too big" }]);
    expect(screen.getByText("실패")).toBeTruthy();
  });

  it("removes the attachment from the widget's × button", () => {
    const { onRemove } = setup("[Image #1]", [shot]);
    fireEvent.click(screen.getByRole("button", { name: "shot.png 빼기" }));
    expect(onRemove).toHaveBeenCalledWith("a");
  });

  it("leaves a placeholder with no attachment as plain text", () => {
    const { container } = setup("[Image #9]", [shot]);
    expect(container.querySelector(".cm-content")?.textContent).toContain("[Image #9]");
  });

  it("deletes the whole placeholder with one Backspace", () => {
    const { view, onChange } = setup("봐줘 [Image #1]", [shot]);
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    fireEvent.keyDown(view.contentDOM, { key: "Backspace", code: "Backspace", keyCode: 8 });
    expect(onChange).toHaveBeenLastCalledWith("봐줘 ");
  });

  it("sends on Enter and breaks the line on Shift+Enter", () => {
    const { view, onSubmit, onChange } = setup("계속해");
    view.dispatch({ selection: { anchor: 3 } });
    fireEvent.keyDown(view.contentDOM, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(view.contentDOM, { key: "Enter", code: "Enter", keyCode: 13, shiftKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith("계속해\n");
  });

  it("reports each edit as the new text", () => {
    const { view, onChange } = setup("계속");
    view.dispatch({ changes: { from: 2, insert: "해" } });
    expect(onChange).toHaveBeenLastCalledWith("계속해");
  });

  it("shows a value set from outside, such as the cleared box after sending", () => {
    const props = { onChange: vi.fn(), onSubmit: vi.fn(), onRemove: vi.fn(), onFiles: vi.fn() };
    const { container, rerender } = render(<PromptEditor value="계속해" attachments={[]} placeholder="" {...props} />);
    rerender(<PromptEditor value="" attachments={[]} placeholder="" {...props} />);
    expect(viewOf(container).state.doc.toString()).toBe("");
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("hands pasted files to onFiles instead of inserting them", () => {
    const { view, onFiles } = setup("");
    const file = new File(["x"], "shot.png", { type: "image/png" });
    fireEvent.paste(view.contentDOM, { clipboardData: { files: [file], types: ["Files"], getData: () => "" } });
    expect(onFiles).toHaveBeenCalledWith([file]);
  });

  it("does not send while a Korean syllable is still being composed", () => {
    const { view, onSubmit } = setup("계속");
    fireEvent.compositionStart(view.contentDOM);
    fireEvent.keyDown(view.contentDOM, { key: "Enter", code: "Enter", keyCode: 13, isComposing: true });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("puts the caret where it was asked, once the new text from outside arrives", () => {
    const props = { onChange: vi.fn(), onSubmit: vi.fn(), onRemove: vi.fn(), onFiles: vi.fn() };
    const cursorRef = createRef<DraftCursor | null>();
    const { container, rerender } = render(<PromptEditor value="이거 봐줘" attachments={[]} placeholder="" cursorRef={cursorRef} {...props} />);
    cursorRef.current?.place(13);
    rerender(<PromptEditor value="이거 [Image #1] 봐줘" attachments={[]} placeholder="" cursorRef={cursorRef} {...props} />);
    expect(viewOf(container).state.selection.main.head).toBe(13);
  });

  it("redraws a widget whose upload error changed", () => {
    const failed: Attachment = { ...shot, kind: "error", message: "first" };
    const props = { onChange: vi.fn(), onSubmit: vi.fn(), onRemove: vi.fn(), onFiles: vi.fn() };
    const { container, rerender } = render(<PromptEditor value="[Image #1]" attachments={[failed]} placeholder="" {...props} />);
    rerender(<PromptEditor value="[Image #1]" attachments={[{ ...failed, message: "second" }]} placeholder="" {...props} />);
    expect(container.querySelector("[title*='[Image #1]']")?.getAttribute("title")).toContain("second");
  });
});
