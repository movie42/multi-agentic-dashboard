import { describe, expect, it } from "vitest";
import type { ScreenShape } from "@/common/simulator/types";
import { androidBody, isCover } from "./androidBody";

const inner = { width: 2448, height: 1848 };
const cover = { width: 1248, height: 1972 };
const open: ScreenShape = { rotation: 0, ...inner, turned: 0, hinge: 180, panels: { inner, cover } };
const phone: ScreenShape = { rotation: 0, width: 1080, height: 2400, turned: 0 };

describe("an Android device's body", () => {
  it("shows the whole picture on one part when it does not fold", () => {
    const body = androidBody(phone);
    expect(body.fold).toBeNull();
    expect(body.still.picture).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(body.aspect).toBeCloseTo((1080 + 2 * 53) / (2400 + 2 * 53), 2);
  });

  it("lies flat while open: two halves of the picture side by side, neither turned", () => {
    const { still, fold } = androidBody(open);
    expect(still.picture).toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    expect(fold?.flap.picture).toEqual({ x: 0, y: 0, width: 0.5, height: 1 });
    expect([fold?.turn, fold?.shift]).toEqual(["rotateY(0deg)", "translate(0%, 0%)"]);
  });

  it("closes the left half over the right one, with the outer panel on its back, and stays in the middle", () => {
    const { fold } = androidBody({ ...open, hinge: 0, ...cover });
    expect([fold?.turn, fold?.back, fold?.shift]).toEqual(["rotateY(180deg)", "rotateY(180deg)", "translate(-25%, 0%)"]);
    expect(fold?.cover.picture).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(androidBody({ ...open, hinge: 130 }).fold?.turn).toBe("rotateY(50deg)");
  });

  it("folds up and down after a quarter turn, from the side the device's left went to", () => {
    const turned = (degrees: 90 | 270) => androidBody({ ...open, width: 1848, height: 2448, turned: degrees, hinge: 0 }).fold;
    // Turned counterclockwise the left side is at the bottom.
    expect([turned(90)?.flap.picture.y, turned(90)?.turn, turned(90)?.shift]).toEqual([0.5, "rotateX(180deg)", "translate(0%, 25%)"]);
    expect([turned(270)?.flap.picture.y, turned(270)?.turn, turned(270)?.shift]).toEqual([0, "rotateX(-180deg)", "translate(0%, -25%)"]);
  });

  it("keeps the buttons on the side they are built in", () => {
    const placeOf = (shape: ScreenShape) => androidBody(shape).buttons.find(({ name }) => name === "Sleep/Wake");
    expect(placeOf(phone)?.x).toBe(1);
    expect(placeOf({ ...phone, width: 2400, height: 1080, turned: 90 })).toMatchObject({ y: 0, upright: false });
  });

  it("tells the outer panel's picture from the inner one's, turned or not", () => {
    expect([isCover(cover, open), isCover({ width: 1972, height: 1248 }, open), isCover(inner, open), isCover(cover, phone)]).toEqual([true, true, false, false]);
  });
});
