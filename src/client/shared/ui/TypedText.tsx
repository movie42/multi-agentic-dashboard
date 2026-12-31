import type { Nodes, Root } from "mdast";
import { isDiff, isLiteralEmphasis } from "../lib/markdownText";
import { Markdown } from "./Markdown";

/** Formatting worth drawing; a plain sentence has none of it. */
const FORMATTED = /^\s*(?:```|#{1,6} \S|[-*] \S|\d+[.)] \S|> \S)|\*\*\S[^*\n]*\*\*|~~\S[^~\n]*~~|`[^`\n]+`|\]\(\S+\)|^\s*\|?\s*:?-{3,}:?\s*\|/m;
/** A deeply indented line that is not a list item, as in a log or a script. */
const INDENTED = /^(?:\t| {4,})(?!\s*(?:[-*+]|\d+[.)]) )\s*\S/m;

function asTyped(node: Nodes, source: string): Nodes {
  if (node.type === "html" && /^<br\s*\/?>$/i.test(node.value)) return { type: "break" };
  const from = node.position?.start.offset;
  const to = node.position?.end.offset;
  if ((node.type === "emphasis" || node.type === "strong") && from !== undefined && to !== undefined && isLiteralEmphasis(source, from, to)) {
    return { type: "text", value: source.slice(from, to) };
  }
  if ("children" in node) Object.assign(node, { children: node.children.map((child) => asTyped(child, source)) });
  return node;
}

/** Draws what the prompt box draws: marks inside a path stay, and `<br>` breaks the line of a table cell. */
function remarkAsTyped() {
  return (tree: Root, file: { toString: () => string }) => {
    asTyped(tree, file.toString());
  };
}

const PLUGINS = [remarkAsTyped];

interface TypedTextProps {
  text: string;
}

/** What a person sent, drawn the way the prompt box drew it. */
export function TypedText({ text }: TypedTextProps) {
  const isCode = isDiff(text) || INDENTED.test(text.replace(/^\s*```[\s\S]*?^\s*```/gm, ""));
  if (isCode || !FORMATTED.test(text)) return <p className="whitespace-pre-wrap">{text}</p>;
  return (
    <div className="md-typed max-w-full min-w-0">
      <Markdown text={text} plugins={PLUGINS} />
    </div>
  );
}
