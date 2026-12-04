"use client";

import { useRef } from "react";
import { SLACK_DRAFT_FENCE } from "@/common/bots/thread";
import { Markdown } from "@/client/shared/ui/Markdown";
import { SlackCopyButton } from "./SlackCopyButton";

type AnswerPart = { kind: "text" | "draft"; text: string };

const DRAFT_OPEN = `\`\`\`${SLACK_DRAFT_FENCE}`;

/** A draft still streaming has no closing fence yet; the rest of the answer is its draft until one arrives. */
function partsOf(text: string): AnswerPart[] {
  const grouped = text.split("\n").reduce<{ kind: AnswerPart["kind"]; lines: string[] }[]>((groups, line) => {
    const current = groups.at(-1) ?? { kind: "text", lines: [] };
    if (current.kind === "text" && line.trim() === DRAFT_OPEN) return [...groups, { kind: "draft", lines: [] }];
    if (current.kind === "draft" && line.trim() === "```") return [...groups, { kind: "text", lines: [] }];
    return [...groups.slice(0, -1), { kind: current.kind, lines: [...current.lines, line] }];
  }, []);
  return grouped.flatMap((group) => {
    const body = group.lines.join("\n").replace(/^\n+|\n+$/g, "");
    return body.trim() ? [{ kind: group.kind, text: body }] : [];
  });
}

/** The answer as plain text, with the draft fences taken out. */
export function answerPlainText(text: string): string {
  return partsOf(text)
    .map((part) => part.text)
    .join("\n\n");
}

interface SlackDraftBoxProps {
  text: string;
}

function SlackDraftBox({ text }: SlackDraftBoxProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  return (
    <div role="group" aria-label="Slack 초안" className="my-2 rounded-[10px] bg-tint px-4 pt-1.5 pb-1 shadow-[inset_0_0_0_1px_var(--hair)]">
      <div data-copy-skip className="flex items-center gap-2">
        <span className="flex-1 text-[12px] font-semibold text-muted">Slack 초안</span>
        <SlackCopyButton source={bodyRef} plainText={text} label="Slack용 복사" />
      </div>
      <div ref={bodyRef}>
        <Markdown text={text} />
      </div>
    </div>
  );
}

interface SlackDraftMarkdownProps {
  text: string;
}

/** Markdown that draws each ```slack fence as a draft box the person copies on its own. */
export function SlackDraftMarkdown({ text }: SlackDraftMarkdownProps) {
  const parts = partsOf(text);
  if (!parts.some((part) => part.kind === "draft")) return <Markdown text={text} />;
  return (
    <>
      {parts.map((part, index) =>
        part.kind === "draft" ? <SlackDraftBox key={`draft-${index}`} text={part.text} /> : <Markdown key={`text-${index}`} text={part.text} />,
      )}
    </>
  );
}
