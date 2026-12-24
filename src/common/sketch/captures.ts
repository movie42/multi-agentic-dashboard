import type { ScreenCapture } from "./types";

/** Such as 1:05. */
export const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** `scenes` are pictures out of a recording: a session can look at a picture but not at a movie. */
export function captureMessage(device: string, { kind, path, seconds = 0 }: ScreenCapture, note: string, scenes: readonly { path: string; at: number }[]): string {
  const about = kind === "video" ? `${device} 화면을 ${Math.round(seconds)}초 동안 녹화한 영상이에요: ${path}` : `${device} 화면을 캡처한 이미지예요. 열어 확인해 주세요: ${path}`;
  const shown = scenes.length > 0 ? ["영상에서 시간 순서로 뽑은 장면이에요. 이미지를 열어 확인해 주세요.", ...scenes.map((scene) => `${scene.at}초: ${scene.path}`)].join("\n") : "";
  return [note.trim(), about, shown].filter(Boolean).join("\n\n");
}
