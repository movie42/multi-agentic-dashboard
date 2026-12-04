import { describe, expect, it } from "vitest";
import { toSlackHtml } from "./slackClipboard";

function sourceOf(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("toSlackHtml", () => {
  it("keeps a table as a table, since a rendered table pastes into Slack as a table and a list collapses into one line", () => {
    const html = toSlackHtml(sourceOf('<table class="x"><thead><tr><th>항목</th><th>요청</th></tr></thead><tbody><tr><td>page</td><td>1부터</td></tr></tbody></table>'));
    const pasted = sourceOf(html);
    expect(pasted.querySelector("ul")).toBeNull();
    expect([...pasted.querySelectorAll("th")].map((cell) => cell.textContent)).toEqual(["항목", "요청"]);
    expect([...pasted.querySelectorAll("td")].map((cell) => cell.textContent)).toEqual(["page", "1부터"]);
    expect(pasted.querySelector("[class]")).toBeNull();
  });
});
