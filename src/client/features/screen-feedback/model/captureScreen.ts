import type { ScreenRotation } from "@/common/simulator/rotation";
import type { ScreenFrame } from "@/common/sketch/types";
import { uploadAttachment } from "@/client/shared/api/actions";

const QUALITY = 0.92;

/** Keeps the picture the element shows right now, at its own size and turned as it is shown. */
export async function captureScreen(image: HTMLImageElement | HTMLCanvasElement, rotation: ScreenRotation = 0): Promise<ScreenFrame> {
  const [naturalWidth, naturalHeight] = image instanceof HTMLCanvasElement ? [image.width, image.height] : [image.naturalWidth, image.naturalHeight];
  const sideways = rotation === 90 || rotation === 270;
  const width = sideways ? naturalHeight : naturalWidth;
  const height = sideways ? naturalWidth : naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context || width === 0) throw new Error("화면이 아직 나오지 않았어요");
  context.translate(width / 2, height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(image, -naturalWidth / 2, -naturalHeight / 2);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob) throw new Error("화면을 저장하지 못했어요");
  return { path: await uploadAttachment(new File([blob], "screen.jpg", { type: blob.type }), { keep: true }), width, height };
}
