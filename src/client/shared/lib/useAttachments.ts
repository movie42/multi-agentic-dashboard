"use client";

import { useState, type RefObject } from "react";
import { attachmentKind, attachmentToken, type AttachmentKind } from "@/common/attachments/inline";
import { uploadAttachment } from "@/client/shared/api/actions";

interface AttachmentBase {
  id: string;
  name: string;
  type: AttachmentKind;
  /** The placeholder standing for this file in the draft, such as `[Image #1]`. */
  token: string;
  previewUrl: string | null;
}

export type Attachment =
  | (AttachmentBase & { kind: "uploading" })
  | (AttachmentBase & { kind: "ready"; path: string })
  | (AttachmentBase & { kind: "error"; message: string });

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

interface DraftBox {
  text: string;
  setText: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}

export function insertToken(text: string, start: number, end: number, token: string): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before === "" || /\s$/.test(before) ? "" : " ";
  const trail = /^\s/.test(after) ? "" : " ";
  const inserted = `${lead}${token}${trail}`;
  return { text: before + inserted + after, caret: before.length + inserted.length };
}

export function removeToken(text: string, token: string): string {
  const at = text.indexOf(token);
  if (at < 0) return text;
  const before = text.slice(0, at);
  const after = text.slice(at + token.length);
  if (after.startsWith(" ")) return before + after.slice(1);
  if (before.endsWith(" ")) return before.slice(0, -1) + after;
  return before + after;
}

/** The shape of every placeholder `attachmentToken` makes, such as `[Image #1]` or `[PDF #2]`. */
const TOKEN = /\[(?:Image|Video|Audio|PDF|File) #\d+\]/g;

export function nextTokenNumber(tokens: string[], kind: AttachmentKind): number {
  const prefix = attachmentToken(kind, 0).slice(0, -2);
  const used = tokens.filter((token) => token.startsWith(prefix)).map((token) => Number(token.slice(prefix.length, -1)));
  return Math.max(0, ...used) + 1;
}

export function composePrompt(text: string, attachments: { token: string; path: string }[]): string {
  const paths = new Map(attachments.map((attachment) => [attachment.token, attachment.path]));
  return text
    .replace(TOKEN, (token) => paths.get(token) ?? "")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function useAttachments(logTag: string, box: DraftBox) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState(false);

  // A file whose placeholder the person deleted from the draft is no longer part of the message.
  const list = attachments.filter((attachment) => box.text.includes(attachment.token));
  const uploading = list.some((attachment) => attachment.kind === "uploading");
  const ready = list.flatMap((attachment) => (attachment.kind === "ready" ? [attachment] : []));

  const addFiles = (files: File[]) => {
    const accepted = files.filter((file) => file.size <= MAX_ATTACHMENT_BYTES);
    setRejected(accepted.length < files.length);
    if (accepted.length === 0) return;

    const tokens = attachments.map((attachment) => attachment.token);
    const uploads = accepted.map((file) => {
      const type = attachmentKind(file.name);
      const token = attachmentToken(type, nextTokenNumber(tokens, type));
      tokens.push(token);
      const previewUrl = type === "image" ? URL.createObjectURL(file) : null;
      const attachment: Attachment = { id: crypto.randomUUID(), name: file.name, type, token, previewUrl, kind: "uploading" };
      return { file, attachment };
    });
    setAttachments((current) => [...current, ...uploads.map((upload) => upload.attachment)]);

    const textarea = box.textareaRef.current;
    const start = textarea?.selectionStart ?? box.text.length;
    const end = textarea?.selectionEnd ?? box.text.length;
    const next = insertToken(box.text, start, end, uploads.map((upload) => upload.attachment.token).join(" "));
    box.setText(next.text);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(next.caret, next.caret);
    });

    for (const { file, attachment } of uploads) {
      const { id } = attachment;
      uploadAttachment(file)
        .then((filePath) => {
          setAttachments((current) =>
            current.map((item) => (item.id === id ? { ...item, kind: "ready", path: filePath } : item)),
          );
        })
        .catch((error: unknown) => {
          console.error(`[${logTag}] upload`, error);
          const message = error instanceof Error ? error.message : String(error);
          setAttachments((current) => current.map((item) => (item.id === id ? { ...item, kind: "error", message } : item)));
        });
    }
  };

  const revoke = (attachment: Attachment) => {
    if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
  };

  const remove = (id: string) => {
    const target = attachments.find((item) => item.id === id);
    if (!target) return;
    revoke(target);
    box.setText(removeToken(box.text, target.token));
    setAttachments((current) => current.filter((item) => item.id !== id));
  };

  const clear = () => {
    for (const attachment of attachments) revoke(attachment);
    setAttachments([]);
    setRejected(false);
  };

  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files);
    if (files.length === 0) return;
    event.preventDefault();
    addFiles(files);
  };

  const onDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const onDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setDragging(false);
  };

  const onDrop = (event: React.DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  return {
    list,
    uploading,
    hasReady: ready.length > 0,
    /** The text to send: each placeholder replaced by its uploaded file's path. */
    compose: (text: string) => composePrompt(text, ready),
    dragging,
    rejected,
    addFiles,
    remove,
    clear,
    onPaste,
    dropzone: { onDragOver, onDragLeave, onDrop },
  };
}
