import type { AskAttachment } from "@/common/intentDiff/types";
import type { AskPick } from "./askPanel";

/** What rides along with the next message in the agent panel. */
export type PanelAttachment =
  | { kind: "lines"; pick: AskPick }
  | { kind: "commit"; sha: string; subject: string; refs: string[] }
  | { kind: "search"; query: string; files: string[] }
  | { kind: "item"; title: string; body: string };

const MAX_BODY = 4000;

function baseName(file: string): string {
  return file.split("/").pop() ?? file;
}

/** One attachment per key: a new pick with the same key replaces the old one. */
export function attachmentKey(attachment: PanelAttachment): string {
  switch (attachment.kind) {
    case "lines":
      return `lines:${attachment.pick.anchor.file}`;
    case "commit":
      return `commit:${attachment.sha}`;
    case "search":
      return "search";
    case "item":
      return `item:${attachment.title}`;
  }
}

export function attachmentLabel(attachment: PanelAttachment): string {
  switch (attachment.kind) {
    case "lines": {
      const { file, startLine, endLine } = attachment.pick.anchor;
      return startLine === endLine ? `${baseName(file)}:${startLine}` : `${baseName(file)}:${startLine}–${endLine}`;
    }
    case "commit":
      return `${attachment.sha.slice(0, 7)} ${attachment.subject}`;
    case "search":
      return `검색 "${attachment.query}" · 파일 ${attachment.files.length}개`;
    case "item":
      return attachment.title;
  }
}

function textLines(attachment: PanelAttachment): string[] {
  switch (attachment.kind) {
    case "lines": {
      const { file, startLine, endLine } = attachment.pick.anchor;
      return [`- ${file}:${startLine === endLine ? startLine : `${startLine}-${endLine}`}`];
    }
    case "commit": {
      const refs = attachment.refs.length > 0 ? ` (${attachment.refs.join(", ")})` : "";
      return [`- 커밋 ${attachment.sha.slice(0, 10)} "${attachment.subject}"${refs}`];
    }
    case "search":
      return [`- 검색 "${attachment.query}": ${attachment.files.join(", ")}`];
    case "item": {
      if (!attachment.body) return [`- 변경 항목 ${attachment.title}`];
      const body = attachment.body.length > MAX_BODY ? `${attachment.body.slice(0, MAX_BODY)}\n… (잘림)` : attachment.body;
      return [`- 변경 항목 ${attachment.title}`, "```diff", body, "```"];
    }
  }
}

function withPreface(question: string, attachments: PanelAttachment[]): string {
  const text = question.trim();
  if (attachments.length === 0) return text;
  return ["지금 보던 화면에서 붙인 것:", ...attachments.flatMap(textLines), "", text].join("\n");
}

/** Picked lines go to the ask thread as code; everything else is written in front of the question. */
export function askPayload(question: string, attachments: PanelAttachment[]): { question: string; code: AskAttachment[] } {
  const code = attachments.flatMap((attachment) => (attachment.kind === "lines" ? [attachment.pick] : []));
  return { question: withPreface(question, attachments.filter((attachment) => attachment.kind !== "lines")), code };
}

/** A running session reads the files itself, so picked lines go as locations only. */
export function sessionMessage(question: string, attachments: PanelAttachment[]): string {
  return withPreface(question, attachments);
}
