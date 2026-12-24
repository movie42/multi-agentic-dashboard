import { expect, it } from "vitest";
import { createDeviceTurn } from "./deviceTurn";

const COVER = { width: 1398, height: 2034 };
const INNER = { width: 2007, height: 2853 };

it("keeps a foldable the way it is held while the reported orientation still belongs to the other panel", () => {
  const turn = createDeviceTurn();
  expect(turn.rotation({ ...INNER, orientation: "landscape_left" }, 0)).toBe(90);
  turn.rotation({ ...INNER, orientation: "landscape_left" }, 4500);
  expect(turn.rotation({ ...COVER, orientation: "landscape_left" }, 5000)).toBe(0);
  expect(turn.rotation({ ...COVER, orientation: "portrait" }, 6000)).toBe(0);
  expect(turn.rotation({ ...INNER, orientation: "portrait" }, 20_000)).toBe(90);
  expect(turn.rotation({ ...INNER, orientation: "landscape_left" }, 21_000)).toBe(90);
});

it("turns clockwise at once, before the app inside follows", () => {
  const turn = createDeviceTurn();
  const reported = { ...INNER, orientation: "landscape_left" };
  expect(turn.rotation(reported, 0)).toBe(90);
  expect(turn.next(10_000)).toBe("landscape_left");
  expect(turn.rotation(reported, 10_020)).toBe(180);
  expect(turn.rotation({ ...INNER, orientation: "portrait_upside_down" }, 12_000)).toBe(180);
  expect(["next", "next", "next"].map(() => turn.next(13_000))).toEqual(["portrait_upside_down", "landscape_right", "portrait"]);
});

it("follows a turn made elsewhere, such as in Device Hub", () => {
  const turn = createDeviceTurn();
  turn.rotation({ ...INNER, orientation: "landscape_left" }, 0);
  turn.rotation({ ...INNER, orientation: "landscape_left" }, 5000);
  expect(turn.rotation({ ...INNER, orientation: "portrait" }, 60_000)).toBe(0);
  expect(turn.next(70_000)).toBe("portrait");
});

it("does not hold on to a first report made before the panel in use was known", () => {
  const turn = createDeviceTurn();
  turn.rotation({ ...COVER, orientation: "landscape_left" }, 0);
  expect(turn.rotation({ ...INNER, orientation: "landscape_left" }, 300)).toBe(90);
  expect(turn.rotation({ ...INNER, orientation: "landscape_left" }, 9000)).toBe(90);
});

it("takes no word from the cover, whose apps stand still or report for the other panel", () => {
  const turn = createDeviceTurn();
  expect(turn.rotation({ ...COVER, orientation: "landscape_left" }, 0)).toBe(0);
  expect(turn.rotation({ ...COVER, orientation: "landscape_left" }, 9000)).toBe(0);
  expect(turn.rotation({ ...INNER, orientation: "landscape_left" }, 10_000)).toBe(90);
});

it("names the way it is held only once that is sure", () => {
  const turn = createDeviceTurn();
  const reported = { ...INNER, orientation: "portrait_upside_down" };
  turn.rotation(reported, 0);
  expect(turn.held()).toBeNull();
  turn.rotation(reported, 5000);
  expect(turn.held()).toBe("landscape_left");
});
