import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";

interface MarkdownProps {
  text: string;
  /** Remark plugins run after GitHub's markdown. */
  plugins?: NonNullable<Options["remarkPlugins"]>;
}

export function Markdown({ text, plugins = [] }: MarkdownProps) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, ...plugins]}
        components={{
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
