import { expect, it } from "vitest";
import { COVER_PANEL, INNER_PANEL } from "@/common/simulator/panels";
import { createPanelWatch } from "./panelWatch";

it("asks for the panel the hinge lights when the shown one stays behind", () => {
  const watch = createPanelWatch();
  expect(watch({ ...COVER_PANEL, hinge: 180 }, 0)).toBeNull();
  expect(watch({ ...COVER_PANEL, hinge: 180 }, 400)).toBeNull();
  expect(watch({ ...COVER_PANEL, hinge: 180 }, 700)).toEqual(INNER_PANEL);
  expect(watch({ ...INNER_PANEL, hinge: 180 }, 800)).toBeNull();
  expect(watch({ ...INNER_PANEL, hinge: 0 }, 900)).toBeNull();
  expect(watch({ ...INNER_PANEL, hinge: 0 }, 1600)).toEqual(COVER_PANEL);
});

it("leaves the panel alone while the hinge moves or stands where either may be lit", () => {
  const watch = createPanelWatch();
  watch({ ...COVER_PANEL, hinge: 100 }, 0);
  expect(watch({ ...COVER_PANEL, hinge: 130 }, 700)).toBeNull();
  watch({ ...COVER_PANEL, hinge: 80 }, 1000);
  expect(watch({ ...COVER_PANEL, hinge: 80 }, 9000)).toBeNull();
  expect(watch({ ...COVER_PANEL }, 20_000)).toBeNull();
});
