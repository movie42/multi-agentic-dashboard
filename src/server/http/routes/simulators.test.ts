import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import * as simulators from "./simulators";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const EMULATOR = "android:Galaxy_Z_Fold8_API_36";
const host = vi.hoisted(() => ({ list: vi.fn(), view: vi.fn(), touch: vi.fn(), repairTouch: vi.fn(), openDeviceHub: vi.fn() }));
const androids = vi.hoisted(() => ({ list: vi.fn(), stream: vi.fn(), touch: vi.fn() }));
const sketches = vi.hoisted(() => ({ all: vi.fn() }));
const personAtDevice = vi.hoisted(() => ({ note: vi.fn() }));
vi.mock("@/server/container", () => ({ services: () => ({ simulators: host, androids, personAtDevice, sketches }) }));

const app = createApp([
  { method: "GET", path: "/api/simulators", handler: simulators.GET },
  { method: "GET", path: "/api/simulators/:id/stream", handler: simulators.STREAM },
  { method: "POST", path: "/api/simulators/:id/touch", handler: simulators.TOUCH },
  { method: "POST", path: "/api/simulators/:id/repair", handler: simulators.REPAIR },
]);
const call = (path: string, init?: RequestInit) => app.request(`http://127.0.0.1:3100${path}`, { ...init, headers: { host: "127.0.0.1:3100", ...init?.headers } });
const touch = (body: unknown, id = PHONE) => call(`/api/simulators/${id}/touch`, { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  sketches.all.mockResolvedValue({});
  host.list.mockResolvedValue([]);
  host.touch.mockResolvedValue(undefined);
  androids.list.mockResolvedValue([]);
  androids.touch.mockResolvedValue(undefined);
});

describe("simulator routes", () => {
  it("notes that a person's hand is on the device they touch", async () => {
    await touch({ touches: [{ type: "begin", x: 0.5, y: 0.5 }] }, EMULATOR);
    expect(personAtDevice.note).toHaveBeenCalledWith(EMULATOR);
  });

  it("passes the screen through and closes the view when the viewer leaves", async () => {
    const close = vi.fn();
    host.view.mockResolvedValue({ streamUrl: "http://127.0.0.1:9/stream.mjpeg", close });
    const cancelled = vi.fn();
    const upstream = new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(new TextEncoder().encode("--frame")), cancel: cancelled });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(upstream, { headers: { "Content-Type": "multipart/x-mixed-replace; boundary=frame" } }));

    const response = await call(`/api/simulators/${PHONE}/stream`);
    expect(response.headers.get("Content-Type")).toBe("multipart/x-mixed-replace; boundary=frame");
    const reader = response.body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe("--frame");
    expect(close).not.toHaveBeenCalled();
    await reader?.cancel();
    expect(cancelled).toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("closes the view when the screen cannot be read", async () => {
    const close = vi.fn();
    host.view.mockResolvedValue({ streamUrl: "http://127.0.0.1:9/stream.mjpeg", close });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("refused"));
    expect((await call(`/api/simulators/${PHONE}/stream`)).status).toBe(500);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("does not start a screen for another site's page", async () => {
    host.view.mockClear();
    const response = await call(`/api/simulators/${PHONE}/stream`, { headers: { "sec-fetch-site": "cross-site" } });
    expect(response.status).toBe(403);
    expect(host.view).not.toHaveBeenCalled();
  });

  it("sends touches on and refuses ones outside the screen or for a malformed id", async () => {
    const touches = [{ type: "begin", x: 0.5, y: 0.5 }];
    expect((await touch({ touches })).status).toBe(200);
    expect(host.touch).toHaveBeenCalledWith(PHONE, touches);
    expect((await touch({ touches: [{ type: "begin", x: 1.2, y: 0.5 }] })).status).toBe(400);
    expect((await touch({ touches }, "--help")).status).toBe(400);
    expect(host.touch).toHaveBeenCalledTimes(1);
  });

  it("lists iOS and Android together, the running ones first, and iOS alone when Android cannot be read", async () => {
    host.list.mockResolvedValue([{ udid: PHONE, booted: false }]);
    androids.list.mockResolvedValue([{ udid: EMULATOR, booted: true }]);
    expect(await (await call("/api/simulators")).json()).toEqual({ ok: true, simulators: [{ udid: EMULATOR, booted: true }, { udid: PHONE, booted: false }] });
    androids.list.mockRejectedValueOnce(new Error("no adb"));
    expect(await (await call("/api/simulators")).json()).toEqual({ ok: true, simulators: [{ udid: PHONE, booted: false }] });
    host.list.mockRejectedValue(new Error("no Xcode"));
    expect(await (await call("/api/simulators")).json()).toEqual({ ok: true, simulators: [{ udid: EMULATOR, booted: true }] });
    androids.list.mockResolvedValue([]);
    expect((await call("/api/simulators")).status).toBe(500);
  });

  it("lists the few Android emulators ahead of the many iOS simulators that are off", async () => {
    host.list.mockResolvedValue([
      { udid: "off", booted: false },
      { udid: PHONE, booted: true },
    ]);
    androids.list.mockResolvedValue([{ udid: EMULATOR, booted: false }]);
    const { simulators: listed } = (await (await call("/api/simulators")).json()) as { simulators: { udid: string }[] };
    expect(listed.map(({ udid }) => udid)).toEqual([PHONE, EMULATOR, "off"]);
  });

  it("tells which ones a card shows, on whichever canvas", async () => {
    host.list.mockResolvedValue([{ udid: PHONE, booted: true }]);
    androids.list.mockResolvedValue([{ udid: EMULATOR, booted: true }]);
    sketches.all.mockResolvedValue({ shop: [{ kind: "note" }], other: [{ kind: "simulator", device: { udid: PHONE, name: "iPhone" } }, { kind: "simulator" }] });
    const shown = async () => ((await (await call("/api/simulators")).json()) as { simulators: { udid: string; onCanvas?: true }[] }).simulators.map(({ udid, onCanvas }) => [udid, onCanvas]);
    expect(await shown()).toEqual([[EMULATOR, undefined], [PHONE, true]]);
    sketches.all.mockRejectedValue(new Error("unreadable"));
    expect(await shown()).toHaveLength(2);
  });

  it("offers the touch repair of iOS to iOS alone", async () => {
    expect((await call(`/api/simulators/${EMULATOR}/repair`, { method: "POST" })).status).toBe(400);
  });

  it("sends an Android emulator's screen and touches through its own host", async () => {
    host.touch.mockClear();
    androids.stream.mockResolvedValue(new ReadableStream({ start: (controller) => (controller.enqueue(Uint8Array.of(7)), controller.close()) }));
    const response = await call(`/api/simulators/${EMULATOR}/stream`);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([7]);
    const touches = [{ type: "begin", x: 0.5, y: 0.5 }];
    expect((await touch({ touches }, EMULATOR)).status).toBe(200);
    expect(androids.touch).toHaveBeenCalledWith(EMULATOR, touches);
    expect(host.touch).not.toHaveBeenCalled();
    expect((await call(`/api/simulators/${EMULATOR}/stream`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });
});
