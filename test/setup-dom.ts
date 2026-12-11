import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no canvas and logs "not implemented" for every getContext call; code that paints falls back on null.
HTMLCanvasElement.prototype.getContext = () => null;

// jsdom does no layout and leaves Range's measuring methods out; CodeMirror measures text ranges after each update.
Range.prototype.getClientRects = () => document.createElement("div").getClientRects();
Range.prototype.getBoundingClientRect = () => document.createElement("div").getBoundingClientRect();

afterEach(() => {
  cleanup();
});
