import { expect, it } from "vitest";
import { captureMessage } from "./captures";

it("hands over a recording with its scenes in order, as a session cannot watch a movie", () => {
  const text = captureMessage("iPhone Duo", { id: "c", kind: "video", path: "/kept/recording.mp4", at: 0, seconds: 12.4, sent: false }, "버튼이 깜빡여요", [
    { path: "/kept/scene-1.png", at: 0 },
    { path: "/kept/scene-2.png", at: 1.4 },
  ]);
  expect(text).toBe(
    "버튼이 깜빡여요\n\niPhone Duo 화면을 12초 동안 녹화한 영상이에요: /kept/recording.mp4\n\n영상에서 시간 순서로 뽑은 장면이에요. 이미지를 열어 확인해 주세요.\n0초: /kept/scene-1.png\n1.4초: /kept/scene-2.png",
  );
});

it("hands over a screenshot without a word when none was written", () => {
  expect(captureMessage("iPhone Duo", { id: "c", kind: "image", path: "/kept/screen.jpg", at: 0, sent: false }, "  ", [])).toBe("iPhone Duo 화면을 캡처한 이미지예요. 열어 확인해 주세요: /kept/screen.jpg");
});
