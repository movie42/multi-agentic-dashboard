"use client";

import { useState } from "react";
import { copyForSlack } from "@/client/shared/lib/slackClipboard";

interface SlackCopyButtonProps {
  source: React.RefObject<HTMLElement | null>;
  plainText: string;
  /** What gets copied: the draft box says "Slack용 복사", an answer's own button "답 전체 복사". */
  label: string;
}

export function SlackCopyButton({ source, plainText, label }: SlackCopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!source.current) return;
    try {
      await copyForSlack(source.current, plainText);
      setCopied(true);
    } catch (error) {
      console.error("[message] clipboard", error);
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      onBlur={() => setCopied(false)}
      className={`inline-flex shrink-0 items-center gap-1 self-start rounded-md px-1.5 py-0.5 text-[12px] hover:bg-tint hover:text-fg ${copied ? "text-done" : "text-muted"}`}
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-[13px] fill-none stroke-current" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
        <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
      </svg>
      {copied ? "복사됨 · Slack에 붙여 넣기" : label}
    </button>
  );
}
