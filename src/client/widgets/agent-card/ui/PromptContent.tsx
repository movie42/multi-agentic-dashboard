"use client";

import { useState } from "react";
import { splitAttachments, type AttachmentKind } from "@/common/attachments/inline";

const KIND_LABEL: Record<AttachmentKind, string> = {
  image: "이미지",
  video: "동영상",
  audio: "음성",
  pdf: "PDF",
  file: "파일",
};

function rawUrl(path: string): string {
  return `/api/attachments/raw?path=${encodeURIComponent(path)}`;
}

interface AttachmentPreviewProps {
  path: string;
  name: string;
  type: AttachmentKind;
}

/** One attached file drawn where its path stood: a picture, a player, a document frame, or a chip when it cannot be shown. */
function AttachmentPreview({ path, name, type }: AttachmentPreviewProps) {
  const [failed, setFailed] = useState(false);
  const src = rawUrl(path);
  const onError = () => setFailed(true);

  if (failed || type === "file") {
    return (
      <a
        href={src}
        download={name}
        title={path}
        className="flex max-w-full flex-col gap-0.5 rounded-lg bg-tint-2 px-2.5 py-1.5 no-underline"
      >
        <span className="text-[11px] font-semibold text-muted">{failed ? "파일을 찾을 수 없어요" : KIND_LABEL[type]}</span>
        <span className="truncate text-[12px] text-fg">{name}</span>
      </a>
    );
  }
  if (type === "image") {
    return <img src={src} alt={name} title={name} onError={onError} className="max-h-72 max-w-full rounded-lg object-contain" />;
  }
  if (type === "video") {
    return <video src={src} title={name} controls preload="metadata" onError={onError} className="max-h-72 max-w-full rounded-lg" />;
  }
  if (type === "audio") {
    return <audio src={src} title={name} controls preload="metadata" onError={onError} className="w-72 max-w-full" />;
  }
  return <iframe src={src} title={name} className="h-96 w-[32rem] max-w-full rounded-lg bg-bg" />;
}

interface PromptContentProps {
  text: string;
}

/** What the person sent, with each attached file's path replaced by a preview of that file in the same place. */
export function PromptContent({ text }: PromptContentProps) {
  const parts = splitAttachments(text);
  return parts.map((part, index) => {
    if (part.kind === "attachment") return <AttachmentPreview key={index} path={part.path} name={part.name} type={part.type} />;
    const words = parts.length > 1 ? part.text.trim() : part.text;
    return words ? (
      <p key={index} className="whitespace-pre-wrap">
        {words}
      </p>
    ) : null;
  });
}
