import type { ScreenFrame } from "@/common/sketch/types";
import { uploadAttachment } from "@/client/shared/api/actions";

const QUALITY = 0.92;

/** Keeps the picture the image element shows right now, at its own size. */
export async function captureScreen(image: HTMLImageElement): Promise<ScreenFrame> {
  const { naturalWidth: width, naturalHeight: height } = image;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context || width === 0) throw new Error("화면이 아직 나오지 않았어요");
  context.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob) throw new Error("화면을 저장하지 못했어요");
  return { path: await uploadAttachment(new File([blob], "screen.jpg", { type: blob.type }), { keep: true }), width, height };
}
