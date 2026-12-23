import { expect, it, vi } from "vitest";
import { SIMULATOR_TOUCH_LIMIT, type SimulatorTouch } from "@/common/simulator/types";
import { createTouchSender } from "./touchSender";

const at = (type: SimulatorTouch["type"], y: number): SimulatorTouch => ({ type, x: 0.5, y });
const settle = () => new Promise((resolve) => setTimeout(resolve));

it("sends the first touch at once and gathers the ones made while it is out, in order", async () => {
  const gate = Promise.withResolvers<void>();
  const post = vi.fn<(touches: SimulatorTouch[]) => Promise<void>>().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined);
  const send = createTouchSender(post, vi.fn());
  send(at("begin", 0.8));
  send(at("move", 0.6));
  send(at("end", 0.4));
  expect(post.mock.calls).toEqual([[[at("begin", 0.8)]]]);
  gate.resolve();
  await settle();
  expect(post.mock.calls[1]).toEqual([[at("move", 0.6), at("end", 0.4)]]);
});

it("splits a long drag into requests the server accepts", async () => {
  const gate = Promise.withResolvers<void>();
  const post = vi.fn<(touches: SimulatorTouch[]) => Promise<void>>().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined);
  const send = createTouchSender(post, vi.fn());
  Array.from({ length: SIMULATOR_TOUCH_LIMIT + 2 }, () => send(at("move", 0.5)));
  gate.resolve();
  await settle();
  expect(post.mock.calls.map(([touches]) => touches.length)).toEqual([1, SIMULATOR_TOUCH_LIMIT, 1]);
});

it("reports a refused touch, drops the rest of that gesture and works again on the next one", async () => {
  const post = vi.fn<(touches: SimulatorTouch[]) => Promise<void>>().mockRejectedValueOnce(new Error("refused")).mockResolvedValue(undefined);
  const onError = vi.fn();
  const send = createTouchSender(post, onError);
  send(at("begin", 0.8));
  send(at("move", 0.7));
  await settle();
  expect(onError).toHaveBeenCalledTimes(1);
  send(at("begin", 0.2));
  await settle();
  expect(post.mock.calls.at(-1)).toEqual([[at("begin", 0.2)]]);
  expect(post).toHaveBeenCalledTimes(2);
});
