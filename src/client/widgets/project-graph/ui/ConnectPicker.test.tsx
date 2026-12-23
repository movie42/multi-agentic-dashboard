import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ConnectPicker } from "./CanvasOverlays";

it("opens again with the text that could not be sent", () => {
  render(
    <svg>
      <ConnectPicker at={{ x: 0, y: 0 }} zoom={1} fromTitle="앞" toTitle="뒤" unsent={{ kind: "next", prompt: "이어서 할 말" }} onPick={() => {}} onCancel={() => {}} />
    </svg>,
  );
  expect(screen.getByRole("button", { name: "끝나면 다음" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByDisplayValue("이어서 할 말")).toBeTruthy();
});
