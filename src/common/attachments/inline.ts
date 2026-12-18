export type AttachmentKind = "image" | "video" | "audio" | "pdf" | "file";

export type MessagePart =
  | { kind: "text"; text: string }
  | { kind: "attachment"; path: string; name: string; type: AttachmentKind };

const EXTENSIONS: readonly (readonly [AttachmentKind, readonly string[]])[] = [
  ["image", ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"]],
  ["video", ["mp4", "mov", "webm", "m4v"]],
  ["audio", ["mp3", "m4a", "wav", "ogg", "aac", "flac", "opus"]],
  ["pdf", ["pdf"]],
];

const TOKEN_LABEL: Record<AttachmentKind, string> = {
  image: "Image",
  video: "Video",
  audio: "Audio",
  pdf: "PDF",
  file: "File",
};

/**
 * The upload route stores every file as `<tmpdir>/agent-control/attachments/<uuid>/<name>`, and its names hold only
 * letters, digits, `.`, `_` and `-`. A name never ends in `.`, so a full stop after the path stays text.
 */
const ATTACHMENT_PATH = /(?<=^|[\s(\[<"'])(\/\S*?\/agent-control\/attachments\/[0-9a-f-]{36}\/[\p{L}\p{N}._-]*[\p{L}\p{N}_-])/u;

export function attachmentKind(name: string): AttachmentKind {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "file";
  const extension = name.slice(dot + 1).toLowerCase();
  return EXTENSIONS.find(([, extensions]) => extensions.includes(extension))?.[0] ?? "file";
}

export function attachmentToken(kind: AttachmentKind, number: number): string {
  return `[${TOKEN_LABEL[kind]} #${number}]`;
}

export function splitAttachments(text: string): MessagePart[] {
  // Splitting on a capturing pattern alternates text and path: even indexes are text, odd are paths.
  return text.split(ATTACHMENT_PATH).flatMap((piece, index): MessagePart[] => {
    if (index % 2 === 0) return piece ? [{ kind: "text", text: piece }] : [];
    const name = piece.slice(piece.lastIndexOf("/") + 1);
    return [{ kind: "attachment", path: piece, name, type: attachmentKind(name) }];
  });
}
