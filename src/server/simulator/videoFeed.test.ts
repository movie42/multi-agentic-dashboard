import { describe, expect, it, vi } from "vitest";
import type { ScrcpyPacket } from "@/common/simulator/scrcpyStream";
import { createVideoFeed } from "./videoFeed";

const session: ScrcpyPacket = { kind: "session", width: 10, height: 20, bytes: Uint8Array.of(1) };
const picture = (byte: number, length = 1): ScrcpyPacket => ({ kind: "delta", time: byte, data: Uint8Array.of(byte), bytes: new Uint8Array(length).fill(byte) });

const next = async (reader: ReadableStreamDefaultReader<Uint8Array>) => (await reader.read()).value?.[0];

describe("a video feed", () => {
  it("starts every viewer at the beginning of a picture, also one that comes later", async () => {
    const reset = vi.fn();
    const feed = createVideoFeed({ reset });
    const first = feed.open().getReader();
    feed.push(session);
    feed.push(picture(2));
    expect([await next(first), await next(first)]).toEqual([1, 2]);
    const second = feed.open().getReader();
    expect(reset).toHaveBeenCalledTimes(2);
    feed.push(picture(3));
    feed.push(session);
    feed.push(picture(4));
    expect([await next(second), await next(second)]).toEqual([1, 4]);
    expect([await next(first), await next(first), await next(first)]).toEqual([3, 1, 4]);
    feed.end();
  });

  it("skips ahead for a viewer that cannot keep up, and leaves the others alone", async () => {
    const reset = vi.fn();
    const feed = createVideoFeed({ reset, room: 10 });
    const slow = feed.open().getReader();
    feed.push(session);
    feed.push(picture(2, 20));
    feed.push(picture(3, 20));
    reset.mockClear();
    expect([await next(slow), await next(slow)]).toEqual([1, 2]);
    await vi.waitFor(() => expect(reset).toHaveBeenCalled());
    feed.push(session);
    feed.push(picture(4));
    expect([await next(slow), await next(slow)]).toEqual([1, 4]);
    feed.end();
  });

  it("asks again when the screen did not start over", async () => {
    vi.useFakeTimers();
    const reset = vi.fn();
    const feed = createVideoFeed({ reset });
    void feed.open().getReader();
    vi.advanceTimersByTime(1100);
    expect(reset).toHaveBeenCalledTimes(2);
    feed.push(session);
    vi.advanceTimersByTime(5000);
    expect(reset).toHaveBeenCalledTimes(2);
    feed.end();
    vi.useRealTimers();
  });
});
