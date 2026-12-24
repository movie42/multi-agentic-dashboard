import { expect, it, vi } from "vitest";
import type { SimulatorScroll } from "@/common/simulator/types";
import { createScrollSender } from "./scrollSender";

it("adds up the wheel steps made while a request is out", async () => {
  const gate = Promise.withResolvers<void>();
  const post = vi.fn<(scroll: SimulatorScroll) => Promise<void>>().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined);
  const send = createScrollSender(post, vi.fn());
  const step = { x: 0.5, y: 0.5, dx: 0, dy: 0.25 };
  send(step);
  send(step);
  send({ ...step, y: 0.6 });
  gate.resolve();
  await vi.waitFor(() => expect(post.mock.calls).toEqual([[step], [{ x: 0.5, y: 0.6, dx: 0, dy: 0.5 }]]));
});
