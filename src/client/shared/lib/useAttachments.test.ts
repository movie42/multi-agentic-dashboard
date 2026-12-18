import { describe, expect, it } from "vitest";
import { composePrompt, insertToken, nextTokenNumber, removeToken } from "./useAttachments";

describe("insertToken", () => {
  it("puts the placeholder at the caret, spaced from the words around it", () => {
    expect(insertToken("이거 봐줘", 2, 2, "[Image #1]")).toEqual({ text: "이거 [Image #1] 봐줘", caret: 13 });
  });

  it("replaces the selected text", () => {
    expect(insertToken("a XX b", 2, 4, "[PDF #1]")).toEqual({ text: "a [PDF #1] b", caret: 10 });
  });

  it("adds no space at the start of an empty box", () => {
    expect(insertToken("", 0, 0, "[Image #1]")).toEqual({ text: "[Image #1] ", caret: 11 });
  });
});

describe("removeToken", () => {
  it("takes the placeholder and one space beside it out of the text", () => {
    expect(removeToken("이거 [Image #1] 봐줘", "[Image #1]")).toBe("이거 봐줘");
    expect(removeToken("[Image #1] 봐줘", "[Image #1]")).toBe("봐줘");
  });
});

describe("nextTokenNumber", () => {
  it("counts each kind from 1", () => {
    expect(nextTokenNumber([], "image")).toBe(1);
    expect(nextTokenNumber(["image", "video", "image"], "image")).toBe(3);
    expect(nextTokenNumber(["image", "video", "image"], "video")).toBe(2);
    expect(nextTokenNumber(["image"], "pdf")).toBe(1);
  });
});

describe("composePrompt", () => {
  const attachments = [
    { token: "[Image #1]", path: "/tmp/agent-control/attachments/a/shot.png" },
    { token: "[PDF #1]", path: "/tmp/agent-control/attachments/b/spec.pdf" },
  ];

  it("puts each file's path where its placeholder stands", () => {
    expect(composePrompt("이 화면 [Image #1] 을 기획서 [PDF #1] 와 비교해", attachments)).toBe(
      "이 화면 /tmp/agent-control/attachments/a/shot.png 을 기획서 /tmp/agent-control/attachments/b/spec.pdf 와 비교해",
    );
  });

  it("leaves out a file whose placeholder was deleted", () => {
    expect(composePrompt("기획서만 [PDF #1]", attachments)).toBe("기획서만 /tmp/agent-control/attachments/b/spec.pdf");
  });
});
