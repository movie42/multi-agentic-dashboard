import { describe, expect, it } from "vitest";
import { appUrlOf, collectSourceLinks } from "./sourceLinks";

const NOTION = "https://www.notion.so/team/Order-Payment-PRD-0123456789abcdef0123456789abcdef";
const FIGMA = "https://www.figma.com/design/IyW3YQSEq5wTtVrpALjF7s/Compose-Admin?node-id=2684-1066";

describe("collectSourceLinks", () => {
  it("returns nothing when no source names a PRD, Jira issue or Figma file", () => {
    expect(
      collectSourceLinks({ links: [{ url: "https://github.com/a/b/pull/1", label: "PR" }], jira: [], texts: ["see https://example.com"] }),
    ).toEqual([]);
  });

  it("keeps Notion, Jira and Figma links and orders them PRD, Jira, Figma", () => {
    const links = collectSourceLinks({
      links: [
        { url: FIGMA, label: null },
        { url: "https://paycrux.atlassian.net/browse/COMP-12", label: null },
        { url: NOTION, label: null },
      ],
      jira: [],
      texts: [],
    });
    expect(links.map((link) => [link.kind, link.label, link.url])).toEqual([
      ["notion", "Order Payment PRD", NOTION],
      ["jira", "COMP-12", "https://paycrux.atlassian.net/browse/COMP-12"],
      ["figma", "Compose Admin", FIGMA],
    ]);
  });

  it("reads Notion's app.notion.com addresses as a PRD", () => {
    const url = "https://app.notion.com/p/paycrux/41ea2595d0b9808fba9cdabdc2be3803";
    expect(collectSourceLinks({ links: [{ url, label: "기획서 · 매장별 매출추이" }], jira: [], texts: [] })).toEqual([
      { kind: "notion", label: "기획서 · 매장별 매출추이", url },
    ]);
  });

  it("prefers the label a person wrote for the link", () => {
    expect(collectSourceLinks({ links: [{ url: NOTION, label: "주문 결제 기획서" }], jira: [], texts: [] })[0]?.label).toBe("주문 결제 기획서");
  });

  it("finds addresses inside free text such as the session brief", () => {
    const links = collectSourceLinks({ links: [], jira: [], texts: [`기획서는 ${NOTION}, 디자인은 (${FIGMA}) 참고`] });
    expect(links.map((link) => link.url)).toEqual([NOTION, FIGMA]);
  });

  it("shows one Jira chip per key, keeping the one that has an address", () => {
    const links = collectSourceLinks({
      links: [],
      jira: [
        { key: "COMP-12", url: null },
        { key: "COMP-12", url: "https://paycrux.atlassian.net/browse/COMP-12" },
      ],
      texts: [],
    });
    expect(links).toEqual([{ kind: "jira", label: "COMP-12", url: "https://paycrux.atlassian.net/browse/COMP-12" }]);
  });

  it("keeps a Jira key with no known site as a key without an address", () => {
    expect(collectSourceLinks({ links: [], jira: [{ key: "COMP-7", url: null }], texts: [] })).toEqual([
      { kind: "jira", label: "COMP-7", url: null },
    ]);
  });

  it("shows one chip per Figma file even when several frames of it are linked", () => {
    const other = "https://www.figma.com/design/IyW3YQSEq5wTtVrpALjF7s/Compose-Admin?node-id=2692-19782";
    expect(collectSourceLinks({ links: [{ url: FIGMA, label: null }, { url: other, label: null }], jira: [], texts: [] })).toHaveLength(1);
  });
});

describe("appUrlOf", () => {
  it("opens Notion pages in the Notion app", () => {
    expect(appUrlOf(NOTION)).toBe("notion://www.notion.so/team/Order-Payment-PRD-0123456789abcdef0123456789abcdef");
  });

  it("opens app.notion.com pages in the Notion app", () => {
    expect(appUrlOf("https://app.notion.com/p/paycrux/41ea2595d0b9808fba9cdabdc2be3803")).toBe(
      "notion://app.notion.com/p/paycrux/41ea2595d0b9808fba9cdabdc2be3803",
    );
  });

  it("opens Figma files in the Figma app", () => {
    expect(appUrlOf(FIGMA)).toBe("figma://design/IyW3YQSEq5wTtVrpALjF7s/Compose-Admin?node-id=2684-1066");
  });

  it("has no app address for Jira or other links", () => {
    expect(appUrlOf("https://paycrux.atlassian.net/browse/COMP-12")).toBeNull();
    expect(appUrlOf("https://example.com")).toBeNull();
  });
});
