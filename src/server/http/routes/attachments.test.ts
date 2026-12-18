import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "./attachments";

const folder = path.join(os.tmpdir(), "agent-control", "attachments", randomUUID());
const image = path.join(folder, "shot.png");
const video = path.join(folder, "clip.mp4");

function request(target: string, headers: Record<string, string> = {}): Promise<Response> {
  return GET(new Request(`http://127.0.0.1:3100/api/attachments/raw?path=${encodeURIComponent(target)}`, { headers }));
}

beforeAll(async () => {
  await mkdir(folder, { recursive: true });
  await writeFile(image, Buffer.from("png-bytes"));
  await writeFile(video, Buffer.from("0123456789"));
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("GET /api/attachments/raw", () => {
  it("serves an attached image with its content type", async () => {
    const response = await request(image);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(await response.text()).toBe("png-bytes");
  });

  it("answers 404 for a path outside the attachment folder", async () => {
    expect((await request("/etc/hosts")).status).toBe(404);
    expect((await request(path.join(folder, "..", "..", "..", "secret.png"))).status).toBe(404);
  });

  it("answers 404 for a file that is gone", async () => {
    expect((await request(path.join(folder, "missing.png"))).status).toBe(404);
  });

  it("answers a Range request with 206 and the asked bytes", async () => {
    const response = await request(video, { Range: "bytes=2-5" });
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(response.headers.get("Content-Type")).toBe("video/mp4");
    expect(await response.text()).toBe("2345");
  });

  it("answers a Range past the end with 416", async () => {
    const response = await request(video, { Range: "bytes=50-" });
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */10");
  });
});
