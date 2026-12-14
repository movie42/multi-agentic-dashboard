"use client";

import { useRef } from "react";
import { SLACK_DRAFT_FENCE } from "@/common/bots/thread";
import { Markdown } from "@/client/shared/ui/Markdown";
import { SlackCopyButton } from "./SlackCopyButton";

type AnswerPart = { kind: "text" | "draft"; text: string };

/** A fence line: its marker (``` or ~~~, or longer) and the word after it, if any. */
const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)\s*$/;

interface Group {
  kind: AnswerPart["kind"];
  lines: string[];
  /** The draft's own fence marker, which alone closes it. */
  fence?: string;
  /** A code block open inside the draft (a diagram): its closing line belongs to the draft. */
  inner?: string;
}

/**
 * A draft opens on a slack fence however it is written (```slack, ``` Slack, ~~~slack) and closes on a
 * bare line of its own marker; a code block inside it stays in it. A draft still streaming has no closing
 * fence yet; the rest of the answer is its draft until one arrives.
 */
function partsOf(text: string): AnswerPart[] {
  const grouped = text.split("\n").reduce<Group[]>((groups, line) => {
    const current = groups.at(-1) ?? { kind: "text", lines: [] };
    const fence = FENCE.exec(line);
    const marker = fence?.[1] ?? null;
    const word = (fence?.[2] ?? "").toLowerCase();
    const keep = (next: Partial<Group>) => [...groups.slice(0, -1), { ...current, lines: [...current.lines, line], ...next }];
    if (current.kind === "text" && marker && word === SLACK_DRAFT_FENCE) return [...groups, { kind: "draft", lines: [], fence: marker }];
    if (current.kind === "draft" && marker) {
      if (current.inner) return word ? keep({}) : keep({ inner: undefined });
      if (word) return keep({ inner: marker });
      if (marker[0] === current.fence?.[0]) return [...groups, { kind: "text", lines: [] }];
    }
    return keep({});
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
