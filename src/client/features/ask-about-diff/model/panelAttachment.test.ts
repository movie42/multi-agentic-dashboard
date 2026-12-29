import { describe, expect, it } from "vitest";
import { askPayload, attachmentLabel, questionParts, sessionMessage, type PanelAttachment } from "./panelAttachment";

const lines: PanelAttachment = {
  kind: "lines",
  pick: {
    anchor: { kind: "lines", file: "src/a.ts", startLine: 3, endLine: 5 },
    context: { label: "src/a.ts", planItem: null, intents: [], diff: " const a = 1;" },
  },
};
const commit: PanelAttachment = { kind: "commit", sha: "d1b584a9c0ffee", subject: "feat: 저장 버튼 스피너", refs: ["feat/COMP-5-6-7"] };
const search: PanelAttachment = { kind: "search", query: "useDraft", files: ["src/a.ts", "src/b.ts"] };
const item: PanelAttachment = { kind: "item", title: "P2 · 저장 흐름", body: "+ save()" };

describe("askPayload", () => {
  it("sends picked lines as code attachments and leaves the question as typed", () => {
    expect(askPayload("왜?", [lines])).toEqual({ question: "왜?", code: [lines.kind === "lines" ? lines.pick : null] });
  });

  it("puts a commit before the question as its short sha, subject and branches", () => {
    const { question, code } = askPayload("리베이스해 줘", [commit]);
    expect(code).toEqual([]);
    expect(question).toContain('- 커밋 d1b584a9c0 "feat: 저장 버튼 스피너" (feat/COMP-5-6-7)');
    expect(question.endsWith("리베이스해 줘")).toBe(true);
  });

  it("puts a search before the question as its query and the files it found", () => {
    const { question } = askPayload("어디서 써?", [search]);
    expect(question).toContain('- 검색 "useDraft": src/a.ts, src/b.ts');
  });

  it("puts a device's screen before the question as its name and where the picture is", () => {
    const { question, code } = askPayload("뭐가 이상해?", [{ kind: "screen", device: "Galaxy", path: "/data/a.jpg" }]);
    expect(code).toEqual([]);
    expect(question).toContain("- Galaxy 화면 캡처: /data/a.jpg");
    expect(questionParts(question)).toEqual({ text: "뭐가 이상해?", screens: ["Galaxy 화면"] });
  });

  it("shows a question with anything else in front of it as it was sent", () => {
    const { question } = askPayload("첫째\n\n둘째", [commit, { kind: "screen", device: "Galaxy", path: "/data/a.jpg" }]);
    expect(questionParts(question)).toEqual({ text: question, screens: [] });
    expect(questionParts("첫째\n\n둘째")).toEqual({ text: "첫째\n\n둘째", screens: [] });
  });

  it("puts a changes item before the question with its title and changed lines", () => {
    const { question } = askPayload("설명해 줘", [item]);
    expect(question).toContain("- 변경 항목 P2 · 저장 흐름");
    expect(question).toContain("+ save()");
  });

  it("names a changes item alone when its body is not known", () => {
    const { question } = askPayload("설명해 줘", [{ kind: "item", title: "P2 · 저장 흐름", body: "" }]);
    expect(question).toBe("지금 보던 화면에서 붙인 것:\n- 변경 항목 P2 · 저장 흐름\n\n설명해 줘");
  });
});

describe("sessionMessage", () => {
  it("names picked lines by location, since the session reads the files itself", () => {
    const message = sessionMessage("고쳐 줘", [lines, commit]);
    expect(message).toContain("- src/a.ts:3-5");
    expect(message).toContain('- 커밋 d1b584a9c0 "feat: 저장 버튼 스피너"');
    expect(message.endsWith("고쳐 줘")).toBe(true);
  });

  it("sends the text alone when nothing is attached", () => {
    expect(sessionMessage("  안녕  ", [])).toBe("안녕");
  });
});

describe("attachmentLabel", () => {
  it("labels each kind for its chip", () => {
    expect(attachmentLabel(lines)).toBe("a.ts:3–5");
    expect(attachmentLabel(commit)).toBe("d1b584a feat: 저장 버튼 스피너");
    expect(attachmentLabel(search)).toBe('검색 "useDraft" · 파일 2개');
    expect(attachmentLabel(item)).toBe("P2 · 저장 흐름");
  });
});
