// Slack's composer has no headings, so they become bold lines. Tables stay tables:
// a rendered table pastes into Slack as a table, while a list loses its line breaks.
function replaceWith(node: Element, replacement: Node) {
  node.parentNode?.replaceChild(replacement, node);
}

function boldParagraph(doc: Document, text: string): HTMLParagraphElement {
  const paragraph = doc.createElement("p");
  const strong = doc.createElement("b");
  strong.textContent = text;
  paragraph.appendChild(strong);
  return paragraph;
}

export function toSlackHtml(source: HTMLElement): string {
  const root = source.cloneNode(true);
  if (!(root instanceof HTMLElement)) return source.innerHTML;
  const doc = root.ownerDocument;

  root.querySelectorAll("summary, [data-copy-skip]").forEach((node) => node.remove());
  root.querySelectorAll("hr").forEach((node) => node.remove());
  root.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading) =>
    replaceWith(heading, boldParagraph(doc, heading.textContent ?? "")),
  );
  root.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((box) =>
    replaceWith(box, doc.createTextNode(box.checked ? "☑ " : "☐ ")),
  );
  root.querySelectorAll("[class]").forEach((node) => node.removeAttribute("class"));

  return root.innerHTML;
}

export async function copyForSlack(source: HTMLElement, plainText: string): Promise<void> {
  const html = toSlackHtml(source);
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([plainText], { type: "text/plain" }),
    }),
  ]);
}
