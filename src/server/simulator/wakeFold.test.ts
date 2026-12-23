import { describe, expect, it, vi } from "vitest";
import { wakeFold } from "./wakeFold";

const wait = async () => undefined;

describe("wakeFold", () => {
  it("moves the hinge and puts it back when the simulator has not reported one, since it drops touches until then", async () => {
    const fold = vi.fn(async () => undefined);
    await wakeFold({ angle: async () => undefined, fold, wait });
    expect(fold.mock.calls).toEqual([[30], [0]]);
  });

  it("leaves a simulator alone that a person already folded or opened, even when its angle arrives late", async () => {
    const fold = vi.fn(async () => undefined);
    const angles = [undefined, undefined, 180];
    await wakeFold({ angle: async () => angles.shift(), fold, wait });
    expect(fold).not.toHaveBeenCalled();
  });
});
