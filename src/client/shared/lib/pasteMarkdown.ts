import TurndownService from "turndown";

const FORMATTED = "a[href], b, strong, i, em, s, del, strike, h1, h2, h3, h4, h5, h6, ul, ol, table, pre, code, blockquote, img";
const BOLD_PARENT = "b, strong, h1, h2, h3, h4, h5, h6, th";
/** A fence, bold, a link or a table divider: the plain text is the markdown source itself. */
const MARKDOWN_SOURCE = /^\s*```|\*\*\S[^*\n]*\*\*|\]\(https?:|^\s*\|?\s*:?-{3,}:?\s*\|/m;

function isWeight(element: HTMLElement, bold: boolean): boolean {
  const weight = element.style.fontWeight;
  if (!weight) return false;
  return bold ? weight === "bold" || Number(weight) >= 600 : weight === "normal" || Number(weight) < 600;
}

function unwrap(element: Element): void {
  element.replaceWith(...element.childNodes);
}

/** Text styled to show its line breaks gets them as <br>; the converter reads any other line break as a space. */
function showLineBreaks(body: HTMLElement): void {
  body.querySelectorAll<HTMLElement>('[style*="white-space"]').forEach((styled) => {
    if (!/white-space(?:-collapse)?:\s*(?:pre|break-spaces)/.test(styled.getAttribute("style") ?? "")) return;
    const walker = styled.ownerDocument.createTreeWalker(styled, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) if (walker.currentNode instanceof Text) texts.push(walker.currentNode);
    for (const text of texts) {
      if (!text.data.trim() || text.parentElement?.closest("pre, [style*='white-space']") !== styled) continue;
      text.replaceWith(...text.data.split("\n").flatMap((line, index) => (index === 0 ? [line] : [styled.ownerDocument.createElement("br"), line])));
    }
  });
}

/** Evens out what the copying app wrote, so the rules below meet ordinary HTML. */
function normalize(body: HTMLElement): void {
  // Google Docs wraps the whole clipboard in a <b> of normal weight and marks real bold on spans.
  body.querySelectorAll<HTMLElement>("b, strong").forEach((element) => {
    if (isWeight(element, false)) unwrap(element);
  });
  body.querySelectorAll<HTMLElement>("span").forEach((span) => {
    if (!isWeight(span, true) || span.closest(BOLD_PARENT)) return;
    const strong = span.ownerDocument.createElement("strong");
    strong.append(...span.childNodes);
    span.replaceWith(strong);
  });
  body.querySelectorAll("ul > ul, ul > ol, ol > ul, ol > ol").forEach((list) => {
    if (list.previousElementSibling?.tagName === "LI") list.previousElementSibling.append(list);
  });
  body.querySelectorAll("li > p:first-child").forEach(unwrap);
  showLineBreaks(body);
  body.querySelectorAll("pre br").forEach((lineBreak) => lineBreak.replaceWith("\n"));
}

function isDeadLink(node: HTMLElement): boolean {
  return node.nodeName === "A" && !/^(https?|mailto):/i.test(node.getAttribute("href") ?? "");
}

function tableMarkdown(table: HTMLTableElement): string {
  const rows = Array.from(table.rows, (): string[] => []);
  Array.from(table.rows).forEach((row, top) => {
    for (const cell of row.cells) {
      // A cell merged from a row above already holds some of this row's columns.
      const free = rows[top]!.findIndex((text) => text === undefined);
      const left = free < 0 ? rows[top]!.length : free;
      for (const [down, line] of rows.slice(top, top + Math.max(cell.rowSpan, 1)).entries()) {
        for (const across of Array(cell.colSpan).keys()) line[left + across] = down + across === 0 ? cellMarkdown(cell) : "";
      }
    }
  });
  const width = Math.max(...rows.map((row) => row.length));
  const lines = rows.map((row) => `| ${Array.from({ length: width }, (_, column) => row[column] ?? "").join(" | ")} |`);
  lines.splice(1, 0, `|${" --- |".repeat(width)}`);
  return `\n\n${lines.join("\n")}\n\n`;
}

function cellMarkdown(cell: HTMLTableCellElement): string {
  return turndown.turndown(cell).trim().replace(/\|/g, "\\|").replace(/\n+/g, "<br>");
}

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", emDelimiter: "*", hr: "---", br: "" });
// The draft is read as text by a person and an agent, so `snake_case` must not become `snake\_case`.
turndown.escape = (text) => text;
turndown.remove(["style", "script", "meta", "title"]);
turndown.addRule("strike", { filter: ["s", "del"], replacement: (content) => (content.trim() ? `~~${content}~~` : content) });
turndown.addRule("listItem", {
  filter: "li",
  replacement: (content, node) => {
    const list = node.parentElement;
    const number = list instanceof HTMLOListElement ? list.start + Array.from(list.children).indexOf(node) : null;
    const prefix = number === null ? "- " : `${number}. `;
    const text = content.trim().replace(/^(\[[ x]\]) +/, "$1 ").replace(/\n/g, `\n${" ".repeat(prefix.length)}`);
    return `${prefix}${text}${node.nextElementSibling ? "\n" : ""}`;
  },
});
turndown.addRule("checkbox", {
  filter: (node) => node instanceof HTMLInputElement && node.type === "checkbox",
  replacement: (_content, node) => (node instanceof HTMLInputElement && node.checked ? "[x] " : "[ ] "),
});
turndown.addRule("codeBlock", {
  filter: "pre",
  replacement: (_content, node) => {
    const code = (node.textContent ?? "").replace(/\n$/, "");
    const classes = `${node.className} ${node.querySelector("code")?.className ?? ""} ${node.parentElement?.className ?? ""}`;
    const language = /(?:language-|highlight-source-)([\w+#-]+)/.exec(classes)?.[1] ?? "";
    const fence = "`".repeat(Math.max(3, ...Array.from(code.matchAll(/^`{3,}/gm), (match) => match[0].length + 1)));
    return `\n\n${fence}${language}\n${code}\n${fence}\n\n`;
  },
});
turndown.addRule("deadLink", { filter: isDeadLink, replacement: (content) => content });
turndown.addRule("bareLink", {
  filter: (node) => node.nodeName === "A" && !isDeadLink(node) && node.textContent?.trim() === node.getAttribute("href"),
  replacement: (content) => content,
});
turndown.addRule("inlineImage", {
  filter: (node) => node.nodeName === "IMG" && !/^https?:/i.test(node.getAttribute("src") ?? ""),
  replacement: (_content, node) => (node instanceof HTMLImageElement ? node.alt : ""),
});
turndown.addRule("table", {
  // A table of one column, or one that holds another table, only lays the page out.
  filter: (node) => node instanceof HTMLTableElement && !node.querySelector("table") && Array.from(node.rows).some((row) => row.cells.length > 1),
  replacement: (content, node) => (node instanceof HTMLTableElement ? tableMarkdown(node) : content),
});

/** The copied text with its formatting as markdown, or null when the plain text already says it all. */
export function clipboardMarkdown(data: DataTransfer): string | null {
  // VS Code's HTML is only the colors of its theme.
  if (data.types.includes("vscode-editor-data")) return null;
  const html = data.getData("text/html");
  if (!html || MARKDOWN_SOURCE.test(data.getData("text/plain"))) return null;

  const { body } = new DOMParser().parseFromString(html, "text/html");
  normalize(body);
  // JetBrains editors wrap copied code in a single <pre>.
  const only = body.childElementCount === 1 ? body.firstElementChild : null;
  if (only?.tagName === "PRE" || !body.querySelector(FORMATTED)) return null;
  return turndown.turndown(body).replace(/\u00a0/g, " ") || null;
}

/** `onPaste` of a chat textarea: formatted text goes in as markdown, anything else pastes as usual. */
export function pasteMarkdown(event: React.ClipboardEvent<HTMLTextAreaElement>): void {
  if (event.clipboardData.files.length > 0) return;
  const markdown = clipboardMarkdown(event.clipboardData);
  if (markdown === null) return;
  event.preventDefault();
  const box = event.currentTarget;
  // execCommand is deprecated but is the only insert that ⌘Z can undo; jsdom does not have it.
  if (document.execCommand?.("insertText", false, markdown)) return;
  box.setRangeText(markdown, box.selectionStart, box.selectionEnd, "end");
  box.dispatchEvent(new Event("input", { bubbles: true }));
}
