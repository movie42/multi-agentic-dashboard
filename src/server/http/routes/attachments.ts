import { randomUUID } from "node:crypto";
import { mkdir, open, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AttachmentResponse } from "@/common/actions/schema";
import { appEnv } from "@/common/app/env";
import { imageTypeOf, isSvg } from "@/common/files/imageTypes";

const MAX_BYTES = 20 * 1024 * 1024;
const ATTACHMENT_DIR = path.join(os.tmpdir(), "agent-control", "attachments");
/** Files the canvas points at later, out of the temp folder the OS clears. The daemon lets sessions read it: daemon/main.ts. */
const keptDir = () => path.join(appEnv("DATA_DIR") ?? path.join(os.homedir(), ".local", "share", "agent-control"), "attachments");

function safeName(name: string): string {
  const cleaned = path
    .basename(name)
    .replace(/[^\p{L}\p{N}._-]+/gu, "_")
    .replace(/^[._]+/, "")
    .slice(-120);
  return cleaned || "file";
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return Response.json({ ok: false, error: "파일이 없어요" } satisfies AttachmentResponse, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ ok: false, error: "20MB를 넘는 파일은 붙일 수 없어요" } satisfies AttachmentResponse, {
      status: 413,
    });
  }

  try {
    const directory = path.join(form?.get("keep") ? keptDir() : ATTACHMENT_DIR, randomUUID());
    await mkdir(directory, { recursive: true });
    const target = path.join(directory, safeName(file.name));
    await writeFile(target, Buffer.from(await file.arrayBuffer()));
    return Response.json({ ok: true, path: target } satisfies AttachmentResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[attachments]", message);
    return Response.json({ ok: false, error: message } satisfies AttachmentResponse, { status: 500 });
  }
}

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  pdf: "application/pdf",
};

function contentTypeOf(file: string): string {
  const extension = path.extname(file).slice(1).toLowerCase();
  return imageTypeOf(file) ?? MEDIA_TYPES[extension] ?? "application/octet-stream";
}

/** The real file behind `requested` when it lies inside an attachment folder; null otherwise or when it is gone. */
async function attachedFile(requested: string): Promise<string | null> {
  const file = await realpath(requested).catch(() => null);
  const roots = await Promise.all([ATTACHMENT_DIR, keptDir()].map((dir) => realpath(dir).catch(() => null)));
  return file && roots.some((root) => root && file.startsWith(root + path.sep)) ? file : null;
}

type ByteRange = { start: number; end: number } | "whole" | "unsatisfiable";

function byteRange(header: string | null, size: number): ByteRange {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!match || (!match[1] && !match[2])) return "whole";
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : "unsatisfiable";
}

export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("path");
  const file = requested ? await attachedFile(requested) : null;
  // The OS may clear the temp folder between the check above and the open below.
  const handle = file ? await open(file, "r").catch(() => null) : null;
  if (!file || !handle) return new Response("첨부 파일이 없어요", { status: 404 });

  try {
    const { size } = await handle.stat();
    const range = byteRange(request.headers.get("Range"), size);
    if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const start = range === "whole" ? 0 : range.start;
    const length = (range === "whole" ? size - 1 : range.end) - start + 1;
    const body = new Uint8Array(new ArrayBuffer(Math.max(0, length)));
    if (length > 0) await handle.read(body, 0, length, start);
    const headers: Record<string, string> = {
      "Content-Type": contentTypeOf(file),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    // An SVG opened directly must not run its scripts on this origin. The sandbox would also stop Chromium's PDF viewer, so it stays off other files.
    if (isSvg(file)) headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    if (range === "whole") return new Response(body, { headers });
    return new Response(body, {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${size}` },
    });
  } finally {
    await handle.close();
  }
}
