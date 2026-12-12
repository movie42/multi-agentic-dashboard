import { describe, expect, it } from "vitest";
import { extractArtifacts } from "./artifacts";

describe("extractArtifacts", () => {
  it("keeps a Figma link as a figma artifact", () => {
    const found = extractArtifacts("디자인은 [결제 화면](https://www.figma.com/design/AbC123/Shop?node-id=1-2) 이에요", "/repo");
    expect(found).toEqual([{ target: "https://www.figma.com/design/AbC123/Shop?node-id=1-2", label: "결제 화면", kind: "figma" }]);
  });

  it("keeps a bare Notion link as a notion artifact", () => {
    const found = extractArtifacts("기획서 https://www.notion.so/team/PRD-0123456789abcdef 참고", "/repo");
    expect(found).toEqual([{ target: "https://www.notion.so/team/PRD-0123456789abcdef", label: "Notion", kind: "notion" }]);
  });

  it("still drops other web links", () => {
    expect(extractArtifacts("https://example.com/docs", "/repo")).toEqual([]);
  });
});
