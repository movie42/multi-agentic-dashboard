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

  it("pastes formatted text as markdown over the selection", () => {
    const { view, onChange } = setup("앞 여기 뒤");
    view.dispatch({ selection: { anchor: 2, head: 4 } });
    const data: Record<string, string> = { "text/html": '<a href="https://a.dev/x">문서</a>', "text/plain": "문서" };
    fireEvent.paste(view.contentDOM, { clipboardData: { files: [], types: Object.keys(data), getData: (type: string) => data[type] ?? "" } });
    expect(onChange).toHaveBeenLastCalledWith("앞 [문서](https://a.dev/x) 뒤");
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

  it("puts the caret after a draft it opens with and after text set from outside", () => {
    const props = { onChange: vi.fn(), onSubmit: vi.fn() };
    const { container, rerender } = render(<PromptEditor value="이 함수" placeholder="" {...props} />);
    expect(viewOf(container).state.selection.main.head).toBe(4);
    rerender(<PromptEditor value="이 함수 설명해 줘" placeholder="" {...props} />);
    expect(viewOf(container).state.selection.main.head).toBe(10);
  });

  it("redraws a widget whose upload error changed", () => {
    const failed: Attachment = { ...shot, kind: "error", message: "first" };
    const props = { onChange: vi.fn(), onSubmit: vi.fn(), onRemove: vi.fn(), onFiles: vi.fn() };
    const { container, rerender } = render(<PromptEditor value="[Image #1]" attachments={[failed]} placeholder="" {...props} />);
    rerender(<PromptEditor value="[Image #1]" attachments={[{ ...failed, message: "second" }]} placeholder="" {...props} />);
    expect(container.querySelector("[title*='[Image #1]']")?.getAttribute("title")).toContain("second");
  });

  describe("draws markdown as it will look", () => {
    const shown = (container: HTMLElement) => Array.from(container.querySelectorAll(".cm-line"), (line) => line.textContent);

    it("hides the marks of headings, emphasis, code and links", () => {
      const { container, view } = setup("## 배포\n**굵게** *기울임* ~~취소~~ `코드` [문서](https://a.dev/x)");
      expect(shown(container)).toEqual(["배포", "굵게 기울임 취소 코드 문서"]);
      expect(view.state.doc.toString()).toContain("**굵게**");
    });

    it("shows a list with bullets and a fenced block without its fences", () => {
      const { container } = setup("- 하나\n1. 둘\n\n```ts\n**x**\n```");
      expect(shown(container)).toEqual(["•하나", "1. 둘", "", "ts", "**x**", ""]);
    });

    it("leaves ordinary text as typed", () => {
      const text = "snake_case_name 2*3*4 [x] a | b\n    들여쓴 줄";
      expect(shown(setup(text).container).join("\n")).toBe(text);
    });

    it.each(["src/__init__.py 봐줘", "__tests__/a.ts", "`x` 말고 src/**/a**b", "@@ -1 +1 @@\n-  const a = 1;\n+  const a = 2;", "- 하나 빼고\n+ 둘 넣고"])("leaves paths and diffs as typed: %s", (text) => {
      expect(shown(setup(text.replace("`x`", "x")).container).join("\n")).toBe(text.replace("`x`", "x"));
    });

    it("does not tick a checkbox while the box is disabled", () => {
      const onChange = vi.fn();
      render(<PromptEditor value="- [ ] 배포" placeholder="" disabled onChange={onChange} onSubmit={vi.fn()} />);
      fireEvent.click(screen.getByRole("checkbox"));
      expect(onChange).not.toHaveBeenCalled();
    });

    it("ticks and unticks a checkbox in the text", () => {
      const { onChange } = setup("- [ ] 배포\n- [x] 확인");
      const boxes = () => screen.getAllByRole<HTMLInputElement>("checkbox");
      expect(boxes().map((box) => box.checked)).toEqual([false, true]);
      fireEvent.click(boxes()[0]!);
      expect(onChange).toHaveBeenLastCalledWith("- [x] 배포\n- [x] 확인");
      fireEvent.click(boxes()[1]!);
      expect(onChange).toHaveBeenLastCalledWith("- [x] 배포\n- [ ] 확인");
      expect(boxes().map((box) => box.checked)).toEqual([true, false]);
    });

    it("draws a table, and opens its text at the clicked cell", () => {
      const { container, view } = setup("| 이름 | 값 |\n| --- | --- |\n| a\\|b | **1**<br>2 |\n");
      expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["이름", "값"]);
      const cells = screen.getAllByRole("cell");
      expect(cells.map((cell) => cell.textContent)).toEqual(["a|b", "12"]);
      expect(cells[1]!.querySelector("strong")?.textContent).toBe("1");
      fireEvent.mouseDown(cells[1]!);
      expect(container.querySelector("table")).toBeNull();
      expect(view.state.sliceDoc(view.state.selection.main.head)).toBe("**1**<br>2 |\n");
    });

    it("keeps an attachment's preview when it stands in a table", () => {
      setup("| 화면 |\n| --- |\n| [Image #1] |", [shot]);
      expect(screen.getByRole("img", { name: "shot.png" })).toBeTruthy();
    });

    it("draws a pasted markdown table at once", () => {
      const { view, onChange } = setup("");
      const table = "| a | b |\n| --- | --- |\n| 1 | 2 |";
      fireEvent.paste(view.contentDOM, { clipboardData: { files: [], types: ["text/plain"], getData: (type: string) => (type === "text/plain" ? table : "") } });
      expect(onChange).toHaveBeenLastCalledWith(`${table}\n`);
      expect(screen.getByRole("table")).toBeTruthy();
    });

    it.each([
      ["the last letter inside bold, not its hidden mark", "앞 **굵게**", "앞 **굵**"],
      ["the marks too when the last letter goes", "앞 **굵**", "앞 "],
      ["through nested marks", "***굵게***", "***굵***"],
      ["the last letter of a link", "[문서](https://a.dev)", "[문](https://a.dev)"],
    ])("deletes %s", (_name, before, after) => {
      const { view, onChange } = setup(before);
      view.dispatch({ selection: { anchor: before.length } });
      fireEvent.keyDown(view.contentDOM, { key: "Backspace", code: "Backspace", keyCode: 8 });
      expect(onChange).toHaveBeenLastCalledWith(after);
    });

    it("goes on with a checklist on Shift+Enter", () => {
      const { view, onChange } = setup("- [x] 배포");
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      fireEvent.keyDown(view.contentDOM, { key: "Enter", code: "Enter", keyCode: 13, shiftKey: true });
      expect(onChange).toHaveBeenLastCalledWith("- [x] 배포\n- [ ] ");
    });
  });
});
