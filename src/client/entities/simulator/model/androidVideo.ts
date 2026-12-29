import { createPacketReader, type ScrcpyPacket } from "@/common/simulator/scrcpyStream";
import type { SimulatorActionResponse } from "@/common/simulator/types";
import { errorField, readJson } from "@/client/shared/api/json";

export interface AndroidVideo {
  stop: () => void;
}

interface VideoEvents {
  /** The picture is closed after this returns. */
  picture: (picture: VideoFrame) => void;
  end: (error: Error | null) => void;
}

const SPS_MARK = 0x67;

/** The codec's name with the profile and level the stream's settings tell. */
function codecOf(config: Uint8Array): string {
  const at = config.indexOf(SPS_MARK);
  return `avc1.${[...config.subarray(at + 1, at + 4)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function joined(first: Uint8Array, second: Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(first.length + second.length);
  bytes.set(first);
  bytes.set(second, first.length);
  return bytes;
}

/** Plays an Android emulator's screen; `end` runs once when it ends without being stopped. */
export function playAndroidVideo(url: string, on: VideoEvents): AndroidVideo {
  const abort = new AbortController();
  const state: { decoder: VideoDecoder | null; config: Uint8Array | null; over: boolean } = { decoder: null, config: null, over: false };

  const closeDecoder = () => {
    if (state.decoder && state.decoder.state !== "closed") state.decoder.close();
    state.decoder = null;
  };
  const finish = (error: Error | null, told = true) => {
    if (state.over) return;
    state.over = true;
    closeDecoder();
    abort.abort();
    if (told) on.end(error);
  };

  const take = (packet: ScrcpyPacket) => {
    if (packet.kind === "session" || state.over) return;
    if (packet.kind === "config") {
      closeDecoder();
      state.config = packet.data;
      return;
    }
    // Pictures between the settings and the next key picture cannot be decoded.
    if (packet.kind === "delta") {
      state.decoder?.decode(new EncodedVideoChunk({ type: "delta", timestamp: packet.time, data: joined(new Uint8Array(0), packet.data) }));
      return;
    }
    if (!state.config) return;
    if (!state.decoder) {
      state.decoder = new VideoDecoder({
        output: (frame) => {
          if (!state.over) on.picture(frame);
          frame.close();
        },
        error: (error) => finish(error),
      });
      state.decoder.configure({ codec: codecOf(state.config), optimizeForLatency: true, hardwareAcceleration: "prefer-hardware" });
    }
    state.decoder.decode(new EncodedVideoChunk({ type: "key", timestamp: packet.time, data: joined(state.config, packet.data) }));
  };

  const play = async () => {
    const response = await fetch(url, { cache: "no-store", signal: abort.signal });
    if (!response.ok || !response.body) throw new Error(errorField(await readJson<SimulatorActionResponse>(response)) ?? "화면을 불러오지 못했어요");
    const read = createPacketReader();
    const reader = response.body.getReader();
    // eslint-disable-next-line no-restricted-syntax -- a stream is read until it says it is done
    for (let part = await reader.read(); !part.done; part = await reader.read()) read(part.value).forEach(take);
  };
  play().then(
    () => finish(null),
    (error: unknown) => finish(error instanceof Error ? error : new Error(String(error))),
  );
  return { stop: () => finish(null, false) };
}
