import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenShape, Simulator, SimulatorBezel } from "@/common/simulator/types";
import { SimulatorScreen } from "./SimulatorScreen";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const requests: { path: string; body: unknown }[] = [];
const server = { simulators: [] as Simulator[], shape: { rotation: 0, width: 1206, height: 2622 } as ScreenShape, bezel: null as SimulatorBezel | null, bootFails: false };

beforeEach(() => {
  requests.length = 0;
  server.shape = { rotation: 0, width: 1206, height: 2622 };
  server.bezel = null;
  server.bootFails = false;
  server.simulators = [{ udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: false, keptOff: false }];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input);
    if (path.endsWith("/shape")) return Response.json({ ok: true, ...server.shape });
    if (path.includes("/bezel?")) return Response.json({ ok: true, bezel: server.bezel });
    if (init?.method !== "POST") return Response.json({ ok: true, simulators: server.simulators });
    requests.push({ path, body: JSON.parse(String(init.body)) });
    if (path.endsWith("/boot") && server.bootFails) return Response.json({ ok: false, error: "디스크가 가득 찼어요" });
    if (path.endsWith("/recording/stop")) return Response.json({ ok: true, path: "/kept/recording.mp4", seconds: 4 });
    if (path.endsWith("/boot")) server.simulators = server.simulators.map((entry) => ({ ...entry, booted: true, keptOff: false }));
    if (path.endsWith("/shutdown")) server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false, keptOff: true }));
    if (path.endsWith("/repair")) server.simulators = server.simulators.map((entry) => ({ ...entry, touchBlocked: false }));
    return Response.json({ ok: true });
  });
});

afterEach(() => void delete window.agentControl);

const show = (interactive = true, onCanvas = vi.fn()) => showWith({ interactive, onCanvas }).client;

function showWith({ interactive = true, onCanvas = vi.fn() } = {}) {
  const onRecorded = vi.fn();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <div onPointerDown={onCanvas}>
        <SimulatorScreen udid={PHONE} name="iPhone 18 Pro" interactive={interactive} onFreeze={async () => undefined} onScreenshot={async () => undefined} onRecorded={onRecorded} />
      </div>
    </QueryClientProvider>,
  );
  return { client, onRecorded };
}

async function phone() {
  const image = await screen.findByRole("img", { name: "iPhone 18 Pro 화면" });
  // Drawn at half zoom, away from the window's corner.
  image.getBoundingClientRect = () => new DOMRect(100, 50, 200, 400);
  return image;
}

describe("SimulatorScreen", () => {
  it("sends a press to the same spot of the screen at any zoom, and not to the canvas", async () => {
    const onCanvas = vi.fn();
    show(true, onCanvas);
    const image = await phone();
    fireEvent.pointerDown(image, { button: 0, clientX: 150, clientY: 250, pointerId: 1 });
    fireEvent.pointerUp(image, { clientX: 150, clientY: 250, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests).toEqual([
      { path: `/api/simulators/${PHONE}/touch`, body: { touches: [{ type: "begin", x: 0.25, y: 0.5 }] } },
      { path: `/api/simulators/${PHONE}/touch`, body: { touches: [{ type: "end", x: 0.25, y: 0.5 }] } },
    ]);
    expect(onCanvas).not.toHaveBeenCalled();
  });

  it("turns a sideways screen upright and sends the press to the place under it", async () => {
    server.shape = { rotation: 90, width: 2007, height: 2853 };
    show();
    const image = await phone();
    await waitFor(() => expect(screen.getByTestId("simulator-device").style.transform).toContain("rotate(90deg)"));
    image.getBoundingClientRect = () => new DOMRect(0, 0, 400, 200);
    fireEvent.pointerDown(image, { button: 0, clientX: 300, clientY: 20, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]?.body).toEqual({ touches: [{ type: "begin", x: 0.1, y: 0.25 }] });
  });

  it("draws the device's body and puts the screen, cut to its outline, in the opening", async () => {
    server.shape = { rotation: 0, width: 1398, height: 2034 };
    server.bezel = { image: "data:image/png;base64,Ym9keQ==", mask: "data:image/png;base64,bWFzaw==", width: 500, height: 800, screen: { x: 50, y: 40, width: 400, height: 720 }, buttons: [{ name: "Volume Up", page: 12, usage: 233, x: 0, y: 80, width: 50, height: 160 }] };
    show();
    await phone();
    const device = screen.getByTestId("simulator-device");
    await waitFor(() => expect(device.querySelector("img[alt='']")?.getAttribute("src")).toBe(server.bezel?.image));
    const { style } = await phone();
    expect([style.left, style.top, style.width, style.height]).toEqual(["10%", "5%", "80%", "90%"]);
    expect(style.maskImage).toContain("bWFzaw==");
    const volume = screen.getByRole("button", { name: "볼륨 올리기" });
    expect([volume.style.left, volume.style.top, volume.style.width, volume.style.height]).toEqual(["0%", "10%", "10%", "20%"]);
    fireEvent.click(volume);
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/press`, body: { page: 12, usage: 233 } }]));
  });

  it("explains each icon tool in a tooltip", async () => {
    show();
    await phone();
    for (const name of ["화면 멈추고 코멘트 달기", "DeviceHub에서 열기"]) {
      const tool = screen.getByRole("button", { name });
      expect(tool.querySelector("svg")).toBeTruthy();
      expect(tool.parentElement?.querySelector("[role=tooltip]")?.textContent).toBe(name);
    }
  });

  it("keeps a drag that leaves the screen on its edge", async () => {
    show();
    const image = await phone();
    fireEvent.pointerDown(image, { button: 0, clientX: 200, clientY: 250, pointerId: 1 });
    fireEvent.pointerUp(image, { clientX: 200, clientY: 0, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.body).toEqual({ touches: [{ type: "end", x: 0.5, y: 0 }] });
  });

  it("leaves presses to the canvas while another tool is on", async () => {
    const onCanvas = vi.fn();
    show(false, onCanvas);
    fireEvent.pointerDown(await phone(), { button: 0, clientX: 150, clientY: 250, pointerId: 1 });
    expect(onCanvas).toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it("says a simulator is off instead of showing a dead screen", async () => {
    server.simulators = [];
    show();
    expect(await screen.findByText("시뮬레이터가 꺼져 있어요")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("boots a simulator that is off by itself and then shows its screen", async () => {
    server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false }));
    show();
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
    expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/boot`, body: {} }]);
  });

  it("boots one again that went off while it is shown", async () => {
    const client = show();
    await phone();
    server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false }));
    await client.invalidateQueries({ queryKey: ["simulators"] });
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/boot`, body: {} }]));
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
  });

  it("turns the simulator off for good and boots it only when a person asks", async () => {
    const client = show();
    await phone();
    fireEvent.click(screen.getByRole("button", { name: "시뮬레이터 끄기" }));
    const start = await screen.findByRole("button", { name: "켜기" });
    await client.invalidateQueries({ queryKey: ["simulators"] });
    expect(requests.map(({ path }) => path)).toEqual([`/api/simulators/${PHONE}/shutdown`]);
    fireEvent.click(start);
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
  });

  it("does not try over and over when booting fails, and lets a person try", async () => {
    server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false }));
    server.bootFails = true;
    show();
    const start = await screen.findByRole("button", { name: "켜기" });
    expect(screen.getByText("디스크가 가득 찼어요")).toBeTruthy();
    expect(requests).toHaveLength(1);
    server.bootFails = false;
    fireEvent.click(start);
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
  });

  it("sends a drag from the bottom edge as a swipe home, all the way", async () => {
    show();
    const image = await phone();
    fireEvent.pointerDown(image, { button: 0, clientX: 200, clientY: 446, pointerId: 1 });
    fireEvent.pointerUp(image, { clientX: 200, clientY: 250, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests.map(({ body }) => body)).toEqual([{ touches: [{ type: "begin", x: 0.5, y: 0.99, edge: 3 }] }, { touches: [{ type: "end", x: 0.5, y: 0.5, edge: 3 }] }]);
  });

  it("scrolls in the simulator with the wheel, but not while another tool is on", async () => {
    show();
    const image = await phone();
    expect(image.closest("[data-scroll]")).toBeTruthy();
    fireEvent.wheel(image, { clientX: 200, clientY: 250, deltaX: 0, deltaY: 40 });
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/scroll`, body: { x: 0.5, y: 0.5, dx: 0, dy: 0.1 } }]));
    cleanup();
    show(false);
    expect((await phone()).closest("[data-scroll]")).toBeNull();
  });

  it.each([
    ["홈 화면", "press", { key: "home" }],
    ["앱 전환", "press", { key: "app_switcher" }],
    ["돌리기", "turn", {}],
  ])("has a tool for %s", async (name, path, body) => {
    show();
    await phone();
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/${path}`, body }]));
  });

  it("records until it is stopped and hands the recording over", async () => {
    const { onRecorded } = showWith();
    await phone();
    fireEvent.click(screen.getByRole("button", { name: "녹화" }));
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/recording`, body: {} }]));
    server.shape = { ...server.shape, recordingSince: Date.now() };
    fireEvent.click(await screen.findByRole("button", { name: "녹화 끝내기" }));
    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith({ path: "/kept/recording.mp4", seconds: 4 }));
  });

  it("has the desktop app paint the simulator's own surface, and sends presses on it", async () => {
    const watch = vi.fn();
    const unwatch = vi.fn();
    window.agentControl = { notify: vi.fn(), onOpenAgent: vi.fn(), simulatorScreen: { watch, unwatch } };
    server.shape = { rotation: 0, width: 2007, height: 2853, hinge: 180 };
    show();
    const surface = await phone();
    expect(surface.tagName).toBe("CANVAS");
    await waitFor(() => expect(watch).toHaveBeenLastCalledWith(PHONE, { width: 2007, height: 2853 }));
    fireEvent.pointerDown(surface, { button: 0, clientX: 150, clientY: 250, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(1));
    cleanup();
    expect(unwatch).toHaveBeenCalledWith(PHONE);
  });

  it("swaps panels on a fold without a turn, and turns smoothly otherwise", async () => {
    server.shape = { rotation: 90, width: 2007, height: 2853, hinge: 180 };
    show();
    await phone();
    const device = screen.getByTestId("simulator-device");
    await waitFor(() => expect(device.style.transform).toContain("rotate(90deg)"));
    server.shape = { rotation: 0, width: 1398, height: 2034, hinge: 0 };
    await waitFor(() => expect(device.style.transform).toContain("rotate(0deg)"));
    expect(device.style.transition).toBe("");
    server.shape = { rotation: 270, width: 1398, height: 2034, hinge: 0 };
    await waitFor(() => expect(device.style.transform).toContain("rotate(-90deg)"));
    expect(device.style.transition).toContain("transform");
  });

  /** An open device upright on its picture: the inner panel's own top is on the right. */
  const openBody = {
    hinge: 180,
    pieces: [
      [[0.9, 0.2], [0.9, 0.8], [0.5, 0.8], [0.5, 0.2], [0, 0, 1, 0.5]],
      [[0.5, 0.2], [0.5, 0.8], [0.1, 0.8], [0.1, 0.2], [0, 0.5, 1, 0.5]],
    ],
    buttons: [{ x: 0.8, y: 0.18, angle: 0 }, { x: 0.7, y: 0.18, angle: 0 }, { x: 0.92, y: 0.4, angle: 90 }, { x: 0.92, y: 0.6, angle: 90 }],
  };

  it("draws a foldable's body in depth, with the live screen on it only while it lies still and flat", async () => {
    server.shape = { rotation: 90, width: 2007, height: 2853, hinge: 180, body: openBody };
    show();
    const picture = await screen.findByTestId("simulator-body");
    expect(picture.getAttribute("src")).toContain(`/api/simulators/${PHONE}/body`);
    const device = screen.getByTestId("simulator-device");
    await waitFor(() => expect(device.style.visibility).toBe(""));
    expect(device.style.transform).toContain("rotate(90deg)");
    server.shape = { ...server.shape, hinge: 130, body: { ...openBody, hinge: 130 } };
    await waitFor(() => expect(device.style.visibility).toBe("hidden"));
  });

  it("sends a press on the drawn body to the place on the panel under it, and leaves one beside it to the canvas", async () => {
    const onCanvas = vi.fn();
    server.shape = { rotation: 90, width: 2007, height: 2853, hinge: 130, body: { ...openBody, hinge: 130 } };
    show(true, onCanvas);
    const leaf = await waitFor(() => {
      const found = document.querySelector("polygon");
      if (!found) throw new Error("no leaf");
      return found;
    });
    const panel = await phone();
    panel.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 900);
    fireEvent.pointerDown(panel, { button: 0, clientX: 20, clientY: 20, pointerId: 1 });
    expect(onCanvas).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(leaf, { button: 0, clientX: 700, clientY: 450, pointerId: 1 });
    fireEvent.pointerUp(leaf, { clientX: 700, clientY: 450, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(2));
    const { touches } = requests[0]?.body as { touches: { x: number; y: number }[] };
    expect(touches[0]?.x).toBeCloseTo(0.5);
    expect(touches[0]?.y).toBeCloseTo(0.25);
    expect(onCanvas).toHaveBeenCalledTimes(1);
  });

  it("puts the buttons where the drawn body has them", async () => {
    server.shape = { rotation: 90, width: 2007, height: 2853, hinge: 180, body: openBody };
    server.bezel = { image: "data:image/png;base64,Qk9EWQ==", mask: null, width: 500, height: 800, screen: { x: 50, y: 40, width: 400, height: 720 }, buttons: [{ name: "Volume Up", page: 12, usage: 233, x: 0, y: 80, width: 50, height: 160 }] };
    show();
    const volume = await screen.findByRole("button", { name: "볼륨 올리기" });
    await waitFor(() => expect([volume.style.left, volume.style.top]).toEqual(["70%", "18%"]));
    fireEvent.click(volume);
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/press`, body: { page: 12, usage: 233 } }]));
  });

  it("folds and opens only a simulator that has a hinge", async () => {
    show();
    await phone();
    expect(screen.queryByRole("button", { name: "접기" })).toBeNull();
    cleanup();
    server.shape = { rotation: 90, width: 2007, height: 2853, hinge: 180 };
    show();
    expect((await screen.findByRole("button", { name: "펼치기" })).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/fold`, body: { degrees: 0 } }]));
  });

  it("offers to connect touch when Device Hub took it, and warns that apps close", async () => {
    server.simulators = [{ udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: true, keptOff: false }];
    show();
    const connect = await screen.findByRole("button", { name: "터치 연결하기" });
    expect(screen.getByText("이 시뮬레이터에서 실행 중인 앱이 모두 닫혀요")).toBeTruthy();
    const before = (await phone()).getAttribute("src");
    fireEvent.click(connect);
    await waitFor(() => expect(screen.queryByRole("button", { name: "터치 연결하기" })).toBeNull());
    expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/repair`, body: {} }]);
    expect(screen.getByRole("img").getAttribute("src")).not.toBe(before);
  });
});
