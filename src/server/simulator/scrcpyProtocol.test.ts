import { describe, expect, it } from "vitest";
import { pressMessage, scrollMessage, touchMessage } from "./scrcpyProtocol";

const size = { width: 2448, height: 1848 };

describe("what goes to scrcpy", () => {
  it("places a finger on the pixel under it and names the picture's size", () => {
    const message = touchMessage({ type: "begin", x: 0.25, y: 0.5 }, size);
    expect([message[0], message[1]]).toEqual([2, 0]);
    expect([message.readInt32BE(10), message.readInt32BE(14)]).toEqual([612, 924]);
    expect([message.readUInt16BE(18), message.readUInt16BE(20)]).toEqual([2448, 1848]);
    expect(touchMessage({ type: "end", x: 1, y: 1 }, size)[1]).toBe(1);
  });

  it("keeps a finger at the far edge on the screen", () => {
    const message = touchMessage({ type: "move", x: 1, y: 1 }, size);
    expect([message.readInt32BE(10), message.readInt32BE(14)]).toEqual([2447, 1847]);
  });

  it("scrolls down for a wheel turned down, as far as the wheel went", () => {
    const message = scrollMessage({ x: 0.5, y: 0.5, dx: 0, dy: 168 / 1848 }, size, 420);
    expect(message[0]).toBe(3);
    // One step scrolls 64dp, which is 168 pixels at this density; the range is 16 steps.
    expect((message.readInt16BE(15) / 32768) * 16).toBeCloseTo(-1, 2);
    expect(message.readInt16BE(13)).toBe(0);
  });

  it("presses and lets go of Android's own keys", () => {
    const back = pressMessage({ key: "back" });
    expect([back[1], back.readInt32BE(2), back[15], back.readInt32BE(16)]).toEqual([0, 4, 1, 4]);
    expect(pressMessage({ page: 12, usage: 48 }).readInt32BE(2)).toBe(26);
    expect(() => pressMessage({ page: 12, usage: 1 })).toThrow();
  });
});
