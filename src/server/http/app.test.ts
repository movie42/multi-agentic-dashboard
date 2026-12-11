import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { serverAddress } from "./address";

const LOCAL_HOST = { host: "127.0.0.1:3100" };

describe("createApp", () => {
  it("rejects an /api request from another origin with 403", async () => {
    const app = createApp([{ method: "POST", path: "/api/actions", handler: () => Response.json({ ok: true }) }]);
    const response = await app.request("http://127.0.0.1:3100/api/actions", {
      method: "POST",
      headers: { ...LOCAL_HOST, origin: "http://evil.example" },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, error: "forbidden origin" });
  });

  it("passes a same-origin request to the route handler", async () => {
    const app = createApp([{ method: "POST", path: "/api/actions", handler: () => Response.json({ ok: true }) }]);
    const response = await app.request("http://127.0.0.1:3100/api/actions", {
      method: "POST",
      headers: { ...LOCAL_HOST, origin: "http://127.0.0.1:3100" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("answers an unknown /api path with a JSON 404", async () => {
    const app = createApp([]);
    const response = await app.request("http://127.0.0.1:3100/api/nope", { headers: LOCAL_HOST });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: "not found" });
  });

  it("turns a thrown handler error into a 500 and keeps serving", async () => {
    const app = createApp([
      {
        method: "GET",
        path: "/api/broken",
        handler: () => {
          throw new Error("boom");
        },
      },
      { method: "GET", path: "/api/health", handler: () => Response.json({ ok: true }) },
    ]);
    const broken = await app.request("http://127.0.0.1:3100/api/broken", { headers: LOCAL_HOST });
    expect(broken.status).toBe(500);
    const health = await app.request("http://127.0.0.1:3100/api/health", { headers: LOCAL_HOST });
    expect(health.status).toBe(200);
  });
});

describe("serverAddress", () => {
  it("reads PORT and HOSTNAME", () => {
    expect(serverAddress({ PORT: "3199", HOSTNAME: "localhost" })).toEqual({ port: 3199, hostname: "localhost" });
  });

  it("falls back to 127.0.0.1:3100", () => {
    expect(serverAddress({})).toEqual({ port: 3100, hostname: "127.0.0.1" });
  });
});
