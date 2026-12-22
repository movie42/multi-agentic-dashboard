import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";

const LOCAL_HOST = { host: "127.0.0.1:3199" };
let webRoot = "";

beforeAll(async () => {
  webRoot = await mkdtemp(path.join(tmpdir(), "web-root-"));
  await mkdir(path.join(webRoot, "assets"));
  await writeFile(path.join(webRoot, "index.html"), "<!doctype html><div id=root></div>");
  await writeFile(path.join(webRoot, "assets", "main.js"), "console.log('main')");
});

describe("createApp with built web files", () => {
  it("answers a page address such as /files with index.html", async () => {
    const response = await createApp([], { webRoot }).request("http://127.0.0.1:3199/files?path=/repo", { headers: LOCAL_HOST });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<div id=root>');
  });

  it.each(["/", "/index.html", "/files"])("tells the browser to check %s again, so a new build is not hidden by a stored page", async (address) => {
    const response = await createApp([], { webRoot }).request(`http://127.0.0.1:3199${address}`, { headers: LOCAL_HOST });
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });

  it("answers a file under /assets/ with that file", async () => {
    const response = await createApp([], { webRoot }).request("http://127.0.0.1:3199/assets/main.js", { headers: LOCAL_HOST });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("console.log('main')");
  });

  it("answers a missing file such as a previous build's asset with 404, not index.html", async () => {
    const response = await createApp([], { webRoot }).request("http://127.0.0.1:3199/assets/old-abc123.js", { headers: LOCAL_HOST });
    expect(response.status).toBe(404);
  });

  it("answers an unknown /api/ address with a JSON 404, not index.html", async () => {
    const response = await createApp([], { webRoot }).request("http://127.0.0.1:3199/api/nope", { headers: LOCAL_HOST });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: "not found" });
  });
});
