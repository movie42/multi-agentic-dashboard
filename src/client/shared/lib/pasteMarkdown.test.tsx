import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { clipboardMarkdown, pasteMarkdown } from "./pasteMarkdown";

function clipboard(html: string, plain = "", extraTypes: string[] = []) {
  const byType: Record<string, string> = { "text/html": html, "text/plain": plain };
  return { files: [], types: [...Object.keys(byType), ...extraTypes], getData: (type: string) => byType[type] ?? "" };
}

function markdownOf(html: string, plain?: string, extraTypes?: string[]) {
  const data = new DataTransferStub(clipboard(html, plain, extraTypes));
  return clipboardMarkdown(data);
}

/** jsdom has no DataTransfer; only what the converter reads is filled in. */
class DataTransferStub implements DataTransfer {
  dropEffect = "none" as const;
  effectAllowed = "all" as const;
  files = document.createElement("input").files!;
  items = [] as never;
  types: string[];
  getData: (type: string) => string;
  constructor(source: { types: string[]; getData: (type: string) => string }) {
    this.types = source.types;
    this.getData = source.getData;
  }
  clearData() {}
  setData() {}
  setDragImage() {}
}

describe("clipboardMarkdown", () => {
  it("keeps headings, emphasis, inline code and links", () => {
    expect(markdownOf('<h2>배포</h2><p><b>먼저</b> <i>확인</i> <s>취소</s> <code>bun run</code> <a href="https://a.dev/x">문서</a></p>')).toBe(
      "## 배포\n\n**먼저** *확인* ~~취소~~ `bun run` [문서](https://a.dev/x)",
    );
  });

  it("keeps nested and numbered lists", () => {
    expect(markdownOf("<ul><li><p>하나</p><ol><li>가</li><li>나</li></ol></li><li>둘</li></ul>")).toBe("- 하나\n  1. 가\n  2. 나\n- 둘");
  });

  it("nests a list that Google Docs puts beside its item instead of inside it", () => {
    expect(markdownOf("<ul><li>하나</li><ul><li>가</li></ul></ul>")).toBe("- 하나\n  - 가");
  });

  it("keeps checked and unchecked items", () => {
    expect(markdownOf('<ul><li><input type="checkbox" checked> 끝</li><li><input type="checkbox"> 남음</li></ul>')).toBe("- [x] 끝\n- [ ] 남음");
  });

  it("turns a table into a markdown table, its first row as the header", () => {
    expect(markdownOf("<table><tr><td>이름</td><td>값</td></tr><tr><td>a|b</td><td><ul><li>1</li><li>2</li></ul></td></tr></table>")).toBe(
      "| 이름 | 값 |\n| --- | --- |\n| a\\|b | - 1<br>- 2 |",
    );
  });

  it("fences a code block with its language and line breaks", () => {
    expect(markdownOf('<p>실행</p><pre><code class="language-ts">const a = 1;<br>  a_b_c;</code></pre>')).toBe(
      "실행\n\n```ts\nconst a = 1;\n  a_b_c;\n```",
    );
  });

  it("does not put backslashes into ordinary text", () => {
    expect(markdownOf("<p><b>a</b> snake_case [x] 2*3 1. 끝</p>")).toBe("**a** snake_case [x] 2*3 1. 끝");
  });

  it("reads the bold of Google Docs from the span, not from the wrapper around everything", () => {
    expect(markdownOf('<b style="font-weight:normal"><p><span style="font-weight:700">굵게</span><span style="font-weight:400"> 보통</span></p></b>')).toBe(
      "**굵게** 보통",
    );
  });

  it("writes a link once when its text is the address, and drops one that leads nowhere", () => {
    expect(markdownOf('<p><a href="https://a.dev/">https://a.dev/</a> <a href="javascript:void(0)">열기</a></p>')).toBe("https://a.dev/ 열기");
  });

  it("leaves out image bytes", () => {
    expect(markdownOf('<p><b>그림</b> <img alt="표" src="data:image/png;base64,AAAA"> <img alt="로고" src="https://a.dev/l.png"></p>')).toBe(
      "**그림** 표 ![로고](https://a.dev/l.png)",
    );
  });

  it.each([
    ["plain text only", "", "글", []],
    ["markup with no formatting", "<div><span>글</span></div>", "글", []],
    ["code copied from VS Code", "<div><b>const</b></div>", "const", ["vscode-editor-data"]],
    ["code copied from an editor that wraps it all in one pre", "<pre>const <b>a</b></pre>", "const a", []],
    ["text that is markdown already", "<p><b>굵게</b></p>", "**굵게**", []],
  ])("leaves the normal paste alone for %s", (_name, html, plain, types) => {
    expect(markdownOf(html, plain, types)).toBeNull();
  });
});

describe("pasteMarkdown", () => {
  it("puts the markdown over the selection of a textarea and reports the change", () => {
    const onChange = vi.fn();
    function Box() {
      const [text, setText] = useState("앞 여기 뒤");
      return (
        <textarea
          value={text}
          onPaste={pasteMarkdown}
          onChange={(event) => {
            onChange(event.target.value);
            setText(event.target.value);
          }}
        />
      );
    }
    render(<Box />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox");
    box.setSelectionRange(2, 4);
    fireEvent.paste(box, { clipboardData: clipboard("<b>굵게</b>", "굵게") });
    expect(onChange).toHaveBeenCalledWith("앞 **굵게** 뒤");
    expect(box.value).toBe("앞 **굵게** 뒤");
    expect(box.selectionStart).toBe(8);
  });
});
