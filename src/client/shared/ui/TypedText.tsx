import { Markdown } from "./Markdown";

/** Formatting worth drawing; a log or a plain sentence has none of it and keeps its spaces. */
const FORMATTED = /^\s*(?:```|#{1,6} \S|[-*+] \S|\d+[.)] \S|> \S)|\*\*\S[^*\n]*\*\*|~~\S[^~\n]*~~|`[^`\n]+`|\]\(\S+\)|^\s*\|?\s*:?-{3,}:?\s*\|/m;

interface TypedTextProps {
  text: string;
}

/** What a person sent, drawn the way the prompt box drew it. */
export function TypedText({ text }: TypedTextProps) {
  if (!FORMATTED.test(text)) return <p className="whitespace-pre-wrap">{text}</p>;
  return (
    <div className="md-typed max-w-full min-w-0">
      <Markdown text={text} />
    </div>
  );
}
