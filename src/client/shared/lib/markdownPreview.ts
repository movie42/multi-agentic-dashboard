import { insertNewlineContinueMarkup, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, type Range, StateField } from "@codemirror/state";
import { type Command, Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { isDiff, isLiteralEmphasis } from "./markdownText";
import { ATTACHMENT_TOKEN } from "./useAttachments";

/** Inline formatting by its name in the markdown tree: the element a table cell draws, and the class in running text. */
const INLINE: Record<string, { tag: string; className: string }> = {
  StrongEmphasis: { tag: "strong", className: "cm-md-strong" },
  Emphasis: { tag: "em", className: "cm-md-emphasis" },
  Strikethrough: { tag: "s", className: "cm-md-strike" },
  InlineCode: { tag: "code", className: "cm-md-code" },
  Link: { tag: "u", className: "cm-md-link" },
};

interface InlineSpan {
  name: string;
  from: number;
  to: number;
  textFrom: number;
  textTo: number;
}

/** Where the shown text of an inline element starts and ends; null for one that is drawn as it is typed. */
function inlineSpan(node: SyntaxNode, source: string, offset = 0): InlineSpan | null {
  if (!(node.name in INLINE)) return null;
  if (node.name.endsWith("Emphasis") && isLiteralEmphasis(source, node.from - offset, node.to - offset)) return null;
  const open = node.firstChild;
  // `[Image #1]` and `[x]` parse as links too, but lead nowhere.
  if (node.name === "Link" && !node.getChild("URL")) return null;
  const close = node.name === "Link" ? node.getChildren("LinkMark")[1] : node.lastChild;
  if (!open || !close || close.from <= open.to) return null;
  return { name: node.name, from: node.from, to: node.to, textFrom: open.to, textTo: close.from };
}

function childrenOf(node: SyntaxNode): SyntaxNode[] {
  const cursor = node.cursor();
  const children: SyntaxNode[] = [];
  if (cursor.firstChild()) do children.push(cursor.node);
  while (cursor.nextSibling());
  return children;
}

function ancestorsOf(node: SyntaxNode): SyntaxNode[] {
  return node.parent ? [node, ...ancestorsOf(node.parent)] : [node];
}

/** The inline elements whose shown text ends right before `end`, innermost first. */
function spansEndingAt(state: EditorState, end: number, source = state.doc.toString()): InlineSpan[] {
  const outermost = ancestorsOf(syntaxTree(state).resolveInner(end, -1))
    .filter((node) => node.to === end)
    .map((node) => inlineSpan(node, source))
    .findLast((span) => span !== null);
  return outermost ? [...spansEndingAt(state, outermost.textTo, source), outermost] : [];
}

class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const bullet = document.createElement("span");
    bullet.className = "cm-md-bullet";
    bullet.textContent = "•";
    return bullet;
  }
}

class RuleWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const rule = document.createElement("span");
    rule.className = "cm-md-rule";
    return rule;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }

  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.checked;
    box.className = "cm-md-checkbox";
    box.setAttribute("aria-label", "완료");
    // The caret stays where it was.
    box.addEventListener("mousedown", (event) => event.preventDefault());
    box.addEventListener("click", (event) => {
      if (!view.state.facet(EditorView.editable)) {
        event.preventDefault();
        return;
      }
      const mark = view.posAtDOM(box) + 1;
      view.dispatch({ changes: { from: mark, to: mark + 1, insert: this.checked ? " " : "x" }, userEvent: "input" });
    });
    return box;
  }
}

function drawInline(parent: HTMLElement, node: SyntaxNode, source: string, offset: number, from: number, to: number): void {
  // eslint-disable-next-line no-restricted-syntax -- position in the source while the children are walked
  let at = from;
  const text = (end: number) => {
    if (end > at) parent.append(source.slice(at - offset, end - offset));
    at = Math.max(at, end);
  };
  for (const child of childrenOf(node)) {
    if (child.from < from || child.to > to) continue;
    const span = inlineSpan(child, source, offset);
    const isBreak = child.name === "HTMLTag" && /^<br\s*\/?>$/i.test(source.slice(child.from - offset, child.to - offset));
    if (!span && !isBreak && child.name !== "Escape") continue;
    text(child.from);
    if (span) {
      const element = document.createElement(INLINE[span.name]!.tag);
      drawInline(element, child, source, offset, span.textFrom, span.textTo);
      parent.append(element);
    } else if (isBreak) {
      parent.append(document.createElement("br"));
    } else {
      parent.append(source.slice(child.from + 1 - offset, child.to - offset));
    }
    at = child.to;
  }
  text(to);
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly node: SyntaxNode,
  ) {
    super();
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const start = this.node.from;
    const root = document.createElement("div");
    root.className = "cm-md-table";
    const table = document.createElement("table");
    root.append(table);
    for (const row of [...this.node.getChildren("TableHeader"), ...this.node.getChildren("TableRow")]) {
      const line = document.createElement("tr");
      table.append(line);
      // An empty cell has no node of its own, so cells are told apart by the bars between them.
      const bars = row.getChildren("TableDelimiter");
      const edges = [
        ...(bars[0]?.from === row.from ? [] : [{ from: row.from, to: row.from }]),
        ...bars,
        ...(bars.at(-1)?.to === row.to ? [] : [{ from: row.to, to: row.to }]),
      ];
      const cells = row.getChildren("TableCell");
      edges.slice(0, -1).forEach((edge, index) => {
        const cell = cells.find((item) => item.from >= edge.to && item.to <= edges[index + 1]!.from);
        const box = document.createElement(row.name === "TableHeader" ? "th" : "td");
        if (cell) drawInline(box, cell, this.source, start, cell.from, cell.to);
        const offset = (cell?.from ?? edge.to) - start;
        box.addEventListener("mousedown", (event) => {
          event.preventDefault();
          view.dispatch({ selection: { anchor: view.posAtDOM(root) + offset } });
          view.focus();
        });
        line.append(box);
      });
    }
    return root;
  }
}

interface Preview {
  drawn: DecorationSet;
  /** Hidden marks the caret steps over in one go. */
  hidden: DecorationSet;
}

function buildPreview(state: EditorState): Preview {
  const { doc } = state;
  const text = doc.toString();
  if (isDiff(text)) return { drawn: Decoration.none, hidden: Decoration.none };
  const caret = state.selection.main;
  const drawn: Range<Decoration>[] = [];
  const hidden: Range<Decoration>[] = [];
  const hide = (from: number, to: number, widget?: WidgetType) => {
    if (to <= from) return;
    const range = Decoration.replace({ widget }).range(from, to);
    drawn.push(range);
    hidden.push(range);
  };
  /** The end of a line mark with the one space after it. */
  const withSpace = (to: number) => (doc.sliceString(to, to + 1) === " " ? to + 1 : to);
  const styleLines = (from: number, to: number, className: string) => {
    const first = doc.lineAt(from).number;
    const count = doc.lineAt(to).number - first + 1;
    drawn.push(...Array.from({ length: count }, (_, index) => Decoration.line({ class: className }).range(doc.line(first + index).from)));
  };

  syntaxTree(state).iterate({
    enter: (ref) => {
      const { name, from, to, node } = ref;
      const span = inlineSpan(node, text);
      if (span) {
        hide(from, span.textFrom);
        hide(span.textTo, to);
        const url = node.getChild("URL");
        const attributes = url ? { title: doc.sliceString(url.from, url.to) } : undefined;
        drawn.push(Decoration.mark({ class: INLINE[name]!.className, attributes }).range(span.textFrom, span.textTo));
        return true;
      }
      if (name.startsWith("ATXHeading")) {
        const mark = node.firstChild;
        // "#" alone is a heading being typed.
        if (!mark || mark.to === to) return false;
        styleLines(from, from, "cm-md-heading");
        hide(mark.from, withSpace(mark.to));
      } else if (name === "FencedCode") {
        const fences = node.getChildren("CodeMark");
        styleLines(from, to, "cm-md-block");
        // An open fence is still being typed.
        if (fences.length > 1) fences.forEach((fence) => hide(fence.from, fence.to));
        return false;
      } else if (name === "ListMark" && node.parent?.parent?.name === "BulletList") {
        const task = node.parent.getChild("Task");
        if (task) hide(from, task.from);
        else hide(from, withSpace(to), new BulletWidget());
      } else if (name === "TaskMarker") {
        hide(from, withSpace(to), new CheckboxWidget(doc.sliceString(from + 1, from + 2) !== " "));
      } else if (name === "Blockquote") {
        styleLines(from, to, "cm-md-quote");
      } else if (name === "QuoteMark") {
        hide(from, withSpace(to));
      } else if (name === "HorizontalRule") {
        hide(from, to, new RuleWidget());
      } else if (name === "Table") {
        const source = doc.sliceString(from, to);
        const wholeLines = doc.lineAt(from).from === from && doc.lineAt(to).to === to;
        const editing = caret.head > from && caret.head <= to;
        // An attachment is drawn by the editor itself, which a table widget would cover.
        if (!wholeLines || editing || source.search(ATTACHMENT_TOKEN) >= 0) return false;
        drawn.push(Decoration.replace({ widget: new TableWidget(source, node), block: true }).range(from, to));
        return false;
      }
      return true;
    },
  });
  return { drawn: Decoration.set(drawn, true), hidden: Decoration.set(hidden, true) };
}

const previewField = StateField.define<Preview>({
  create: buildPreview,
  update(value, transaction) {
    const parsed = syntaxTree(transaction.state) !== syntaxTree(transaction.startState);
    return transaction.docChanged || transaction.selection || parsed ? buildPreview(transaction.state) : value;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.drawn),
    EditorView.atomicRanges.from(field, (value) => () => value.hidden),
  ],
});

/** Backspace after **bold** takes its last letter; without this it would take the hidden mark and bring back the other one. */
const deleteInsideMarks: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return false;
  const spans = spansEndingAt(state, main.head);
  const innermost = spans[0];
  if (!innermost) return false;
  const end = innermost.textTo;
  const line = state.doc.lineAt(end);
  const letter = { from: line.from + state.doc.sliceString(line.from, end).search(/.$/u), to: end };
  // Marks left around nothing go with the last letter.
  const gone = spans.reduce((cut, span) => (cut.from === span.textFrom && cut.to === span.textTo ? { from: span.from, to: span.to } : cut), letter);
  view.dispatch({ changes: gone, userEvent: "delete.backward", scrollIntoView: true });
  return true;
};

const previewTheme = EditorView.theme({
  ".cm-md-heading": { fontSize: "15px", fontWeight: "700" },
  ".cm-md-strong": { fontWeight: "600" },
  ".cm-md-emphasis": { fontStyle: "italic" },
  ".cm-md-strike": { textDecoration: "line-through" },
  ".cm-md-code": { font: "0.86em var(--font-mono)", backgroundColor: "var(--tint-2)", padding: "1px 5px", borderRadius: "4px" },
  ".cm-md-link": { textDecoration: "underline", textDecorationColor: "var(--faint)", textUnderlineOffset: "3px" },
  ".cm-line.cm-md-block": { font: "0.86em/1.6 var(--font-mono)", backgroundColor: "var(--tint-2)", padding: "0 10px" },
  ".cm-line.cm-md-quote": { borderLeft: "2px solid var(--hair)", paddingLeft: "12px", color: "var(--muted)" },
  ".cm-md-bullet": { display: "inline-block", width: "1.1em", color: "var(--muted)" },
  ".cm-md-checkbox": { width: "14px", height: "14px", margin: "0 6px 0 0", verticalAlign: "-2px", accentColor: "var(--focus)", cursor: "pointer" },
  ".cm-md-rule": { display: "inline-block", width: "100%", borderTop: "1px solid var(--hair)", verticalAlign: "middle" },
  ".cm-md-table": { overflowX: "auto", padding: "4px 0", cursor: "text" },
  ".cm-md-table table": { borderCollapse: "collapse", fontSize: "13px", lineHeight: "1.5" },
  ".cm-md-table th, .cm-md-table td": { border: "1px solid var(--hair)", padding: "4px 10px", textAlign: "left", verticalAlign: "top" },
  ".cm-md-table th": { fontWeight: "600", backgroundColor: "var(--tint-2)" },
  ".cm-md-table strong": { fontWeight: "600" },
  ".cm-md-table code": { font: "0.86em var(--font-mono)" },
});

/** Draws the markdown of a draft as it will look, while the text itself stays markdown. */
export function markdownPreview(): Extension {
  return [
    markdownLanguage.extension,
    previewField,
    keymap.of([
      { key: "Backspace", run: deleteInsideMarks },
      { key: "Shift-Enter", run: insertNewlineContinueMarkup },
    ]),
    previewTheme,
  ];
}
