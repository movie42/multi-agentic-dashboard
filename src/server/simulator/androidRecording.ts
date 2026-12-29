import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PanelSize } from "@/common/simulator/types";
import { errorCode, type ExecFileFn } from "@/server/shared/ports";
import type { AndroidRecorder } from "./AndroidHost";

const MICROSECONDS = 1_000_000;
const ENCODE_TIMEOUT_MS = 300_000;

/** The head of an IVF file, the plainest container that keeps each picture's time. Players use none of the size. */
function ivfHead(): Buffer {
  const head = Buffer.alloc(32);
  head.write("DKIF", 0, "latin1");
  head.writeUInt16LE(32, 6);
  head.write("H264", 8, "latin1");
  head.writeUInt32LE(MICROSECONDS, 16);
  head.writeUInt32LE(1, 20);
  return head;
}

function ivfPicture(time: number, data: Uint8Array): Buffer {
  const head = Buffer.alloc(12);
  head.writeUInt32LE(data.length, 0);
  head.writeBigUInt64LE(BigInt(time), 4);
  return Buffer.concat([head, data]);
}

const encoding = (raw: string, { width, height }: PanelSize, file: string) => [
  "-y",
  "-loglevel",
  "error",
  "-i",
  raw,
  "-vf",
  // The panel's size changes when the device is folded or turned; the movie keeps its first one.
  `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:-1:-1,setsar=1`,
  // A still screen sends no pictures, and a scene cannot be taken out of a long gap.
  "-r",
  "30",
  "-fps_mode",
  "cfr",
  "-c:v",
  "h264_videotoolbox",
  "-b:v",
  "10M",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  file,
];

/** Keeps the video as it comes and makes a movie of it at the end. */
export async function startAndroidRecording(execFile: ExecFileFn): Promise<AndroidRecorder> {
  const folder = await mkdtemp(path.join(os.tmpdir(), "sia-android-"));
  const raw = path.join(folder, "recording.ivf");
  const out = createWriteStream(raw);
  out.on("error", (error) => console.error("[android] recording not kept", error));
  out.write(ivfHead());
  const state: { size: PanelSize | null; config: Uint8Array | null; first: number | null; last: number } = { size: null, config: null, first: null, last: 0 };
  const close = () => new Promise<void>((resolve) => out.end(() => resolve()));
  const clear = () => rm(folder, { recursive: true, force: true });

  return {
    push: (packet) => {
      if (packet.kind === "session") {
        state.size ??= { width: packet.width, height: packet.height };
        return;
      }
      if (!state.size) return;
      if (packet.kind === "config") {
        state.config = packet.data;
        return;
      }
      if (!state.config || (state.first === null && packet.kind !== "key")) return;
      state.first ??= packet.time;
      state.last = packet.time;
      out.write(ivfPicture(packet.time - state.first, packet.kind === "key" ? Buffer.concat([state.config, packet.data]) : packet.data));
    },
    finish: async (file) => {
      await close();
      try {
        if (!state.size || state.first === null) throw new Error("녹화된 화면이 없어요");
        await execFile("ffmpeg", encoding(raw, state.size, file), { timeout: ENCODE_TIMEOUT_MS });
        return (state.last - state.first) / MICROSECONDS;
      } catch (error) {
        throw errorCode(error) === "ENOENT" ? new Error("녹화를 저장하려면 ffmpeg가 필요해요") : error;
      } finally {
        await clear();
      }
    },
    discard: async () => {
      await close();
      await clear();
    },
  };
}
