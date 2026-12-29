import { beforeEach, expect, it, vi } from "vitest";
import { createAndroidPainter } from "./androidPainter";

const inner = { width: 2448, height: 1848 };
const HALF = { x: 0.5, y: 0, width: 0.5, height: 1 };
const drawImage = vi.fn();
const picture = ({ width, height }: typeof inner) => ({ displayWidth: width, displayHeight: height }) as VideoFrame;

beforeEach(() => {
  drawImage.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as null);
});

function shownAt(width: number) {
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: width });
  return canvas;
}

it("has nothing to capture before the first picture", () => {
  expect(createAndroidPainter().whole.width).toBe(0);
});

it("draws a part near the size it shows at, or thin lines get lost, and never larger than the picture", () => {
  const painter = createAndroidPainter();
  const [small, large] = [shownAt(153), shownAt(3000)];
  painter.show(inner, [small, large].map((canvas) => ({ canvas, picture: HALF })));
  painter.draw(picture(inner));
  expect([small.width, small.height]).toEqual([306, 462]);
  expect([large.width, large.height]).toEqual([1224, 1848]);
  expect(drawImage).toHaveBeenCalledWith(painter.whole, 1224, 0, 1224, 1848, 0, 0, 306, 462);
});

it("holds a picture of the other panel back until the body is known to have changed", () => {
  const painter = createAndroidPainter();
  const canvas = shownAt(153);
  painter.show(inner, [{ canvas, picture: HALF }]);
  painter.draw(picture({ width: 1248, height: 1972 }));
  expect(drawImage).toHaveBeenCalledTimes(1);
  painter.show({ width: 1248, height: 1972 }, [{ canvas, picture: { x: 0, y: 0, width: 1, height: 1 } }]);
  expect(drawImage).toHaveBeenCalledTimes(2);
});
