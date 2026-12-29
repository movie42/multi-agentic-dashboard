import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { playAndroidVideo } from "./androidVideo";

const packet = (flags: number, time: number, data: number[]) => [flags, 0, 0, 0, 0, 0, 0, time, 0, 0, 0, data.length, ...data];
const SESSION = [0x80, 0, 0, 0, 0, 0, 0, 10, 0, 0, 0, 20];
/** Pictures not closed soon stop the decoder. */
const closed = vi.fn();
/** A start code and an SPS that names the profile 42 c0 32. */
const SPS = [0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x32];
const decoders: { config: VideoDecoderConfig | null; chunks: { type: string; timestamp: number; data: number[] }[]; closed: boolean; fail: (error: Error) => void }[] = [];

class FakeDecoder {
  state = "unconfigured";
  private readonly seen: (typeof decoders)[number];
  constructor(init: { output: (frame: unknown) => void; error: (error: Error) => void }) {
    this.seen = { config: null, chunks: [], closed: false, fail: init.error };
    this.output = init.output;
    decoders.push(this.seen);
  }
  private readonly output: (frame: unknown) => void;
  configure(config: VideoDecoderConfig) {
    this.state = "configured";
    this.seen.config = config;
  }
  decode(chunk: { type: string; timestamp: number; data: number[] }) {
    this.seen.chunks.push(chunk);
    this.output({ timestamp: chunk.timestamp, close: closed });
  }
  close() {
    this.state = "closed";
    this.seen.closed = true;
  }
}

beforeEach(() => {
  decoders.length = 0;
  vi.stubGlobal("VideoDecoder", FakeDecoder);
  vi.stubGlobal("EncodedVideoChunk", class {
    constructor(init: { type: string; timestamp: number; data: Uint8Array }) {
      Object.assign(this, { ...init, data: [...init.data] });
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

const answer = (bytes: number[], open = false) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new ReadableStream({ start: (controller) => (controller.enqueue(Uint8Array.from(bytes)), open ? undefined : controller.close()) })));

it("decodes from a key picture on, with the settings before it, and starts anew when the screen's size changes", async () => {
  answer([...SESSION, ...packet(0x40, 0, SPS), ...packet(0, 1, [8]), ...packet(0x20, 2, [9]), ...packet(0, 3, [7]), ...SESSION, ...packet(0x40, 0, SPS), ...packet(0x20, 4, [6])]);
  const picture = vi.fn();
  await new Promise<void>((resolve) => playAndroidVideo("/stream", { picture, end: () => resolve() }));
  expect(decoders.map(({ config }) => config?.codec)).toEqual(["avc1.42c032", "avc1.42c032"]);
  expect(decoders[0]?.chunks.map(({ type, timestamp, data }) => [type, timestamp, ...data])).toEqual([["key", 2, ...SPS, 9], ["delta", 3, 7]]);
  expect(picture.mock.calls.map(([frame]) => frame.timestamp)).toEqual([2, 3, 4]);
  expect(closed).toHaveBeenCalledTimes(3);
  expect(decoders.every(({ closed }) => closed)).toBe(true);
});

it("tells why the screen did not come", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: false, error: "켜져 있지 않은 에뮬레이터예요" }, { status: 500 }));
  const error = await new Promise<Error | null>((resolve) => playAndroidVideo("/stream", { picture: vi.fn(), end: resolve }));
  expect(error?.message).toBe("켜져 있지 않은 에뮬레이터예요");
});

it("ends once when the decoder breaks, and says nothing after it is stopped", async () => {
  answer([...SESSION, ...packet(0x40, 0, SPS), ...packet(0x20, 2, [9])], true);
  const end = vi.fn();
  playAndroidVideo("/stream", { picture: vi.fn(), end });
  await vi.waitFor(() => expect(decoders[0]?.chunks).toHaveLength(1));
  decoders[0]?.fail(new Error("broken"));
  await vi.waitFor(() => expect(end).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: "broken" })));

  answer(SESSION, true);
  const later = vi.fn();
  playAndroidVideo("/stream", { picture: vi.fn(), end: later }).stop();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(later).not.toHaveBeenCalled();
});
