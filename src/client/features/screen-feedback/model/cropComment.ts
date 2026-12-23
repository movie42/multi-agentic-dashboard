import type { ScreenComment } from "@/common/sketch/types";
import { attachmentUrl, uploadAttachment } from "@/client/shared/api/actions";

interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const QUALITY = 0.92;
/** How much of the screen's shorter side a close-up shows past the point or area on each side. */
const POINT_MARGIN = 0.2;
const AREA_MARGIN = 0.1;

/** The part of the frozen screen to cut out for a comment, in pixels. */
export function closeUpOf({ frame, x, y, w, h }: ScreenComment): PixelBox {
  const margin = Math.min(frame.width, frame.height) * (w > 0 || h > 0 ? AREA_MARGIN : POINT_MARGIN);
  const left = Math.round(Math.max(0, x * frame.width - margin));
  const top = Math.round(Math.max(0, y * frame.height - margin));
  const right = Math.round(Math.min(frame.width, (x + w) * frame.width + margin));
  const bottom = Math.round(Math.min(frame.height, (y + h) * frame.height + margin));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Cuts the comment's place out of its frozen screen and keeps it as a picture of its own; the frozen screen stays as it was. */
export async function cropComment(comment: ScreenComment): Promise<string> {
  const image = new Image();
  image.src = attachmentUrl(comment.frame.path);
  await image.decode();
  const box = closeUpOf(comment);
  const canvas = document.createElement("canvas");
  canvas.width = box.w;
  canvas.height = box.h;
  canvas.getContext("2d")?.drawImage(image, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob) throw new Error("코멘트 이미지를 만들지 못했어요");
  return uploadAttachment(new File([blob], "comment.jpg", { type: blob.type }), { keep: true });
}
