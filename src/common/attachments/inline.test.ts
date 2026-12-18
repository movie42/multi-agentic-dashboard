import { describe, expect, it } from "vitest";
import { attachmentKind, attachmentToken, splitAttachments } from "./inline";

const IMAGE = "/var/folders/z6/T/agent-control/attachments/08d9bd87-e5cd-4d6d-9746-793166070689/스크린샷_오전_9.46.51.png";
const VIDEO = "/tmp/agent-control/attachments/3ebec2e3-2519-4966-87a2-515aadc9e78b/ScreenRecording_1.MP4";

describe("attachmentKind", () => {
  it("picks the kind from the extension, case ignored", () => {
    expect(attachmentKind("a.PNG")).toBe("image");
    expect(attachmentKind("a.webp")).toBe("image");
    expect(attachmentKind("a.MP4")).toBe("video");
    expect(attachmentKind("a.mov")).toBe("video");
    expect(attachmentKind("a.m4a")).toBe("audio");
    expect(attachmentKind("a.mp3")).toBe("audio");
    expect(attachmentKind("a.pdf")).toBe("pdf");
    expect(attachmentKind("a.zip")).toBe("file");
    expect(attachmentKind("a.heic")).toBe("file");
    expect(attachmentKind("README")).toBe("file");
  });
});

describe("attachmentToken", () => {
  it("names the placeholder the way the Claude Code terminal does", () => {
    expect(attachmentToken("image", 2)).toBe("[Image #2]");
    expect(attachmentToken("video", 1)).toBe("[Video #1]");
    expect(attachmentToken("audio", 1)).toBe("[Audio #1]");
    expect(attachmentToken("pdf", 3)).toBe("[PDF #3]");
    expect(attachmentToken("file", 1)).toBe("[File #1]");
  });
});

describe("splitAttachments", () => {
  it("splits attachment paths in the middle and at the end out of the text", () => {
    expect(splitAttachments(`이거 봐 ${IMAGE} 그리고 ${VIDEO}`)).toEqual([
      { kind: "text", text: "이거 봐 " },
      { kind: "attachment", path: IMAGE, name: "스크린샷_오전_9.46.51.png", type: "image" },
      { kind: "text", text: " 그리고 " },
      { kind: "attachment", path: VIDEO, name: "ScreenRecording_1.MP4", type: "video" },
    ]);
  });

  it("finds a path at the start of a line", () => {
    expect(splitAttachments(`첫 줄\n${IMAGE}`).map((part) => part.kind)).toEqual(["text", "attachment"]);
  });

  it("leaves a path outside the attachment folder as text", () => {
    const text = "열어 봐 /Users/me/project/shot.png";
    expect(splitAttachments(text)).toEqual([{ kind: "text", text }]);
  });

  it("leaves punctuation after a path out of the file name", () => {
    expect(splitAttachments(`(${IMAGE}).`)).toEqual([
      { kind: "text", text: "(" },
      { kind: "attachment", path: IMAGE, name: "스크린샷_오전_9.46.51.png", type: "image" },
      { kind: "text", text: ")." },
    ]);
  });
});
