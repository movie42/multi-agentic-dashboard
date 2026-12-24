import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenShape, Simulator, SimulatorBezel } from "@/common/simulator/types";
import { SimulatorScreen } from "./SimulatorScreen";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const requests: { path: string; body: unknown }[] = [];
const server = { simulators: [] as Simulator[], shape: { rotation: 0, width: 1206, height: 2622 } as ScreenShape, bezel: null as SimulatorBezel | null };

beforeEach(() => {
  requests.length = 0;
  server.shape = { rotation: 0, width: 1206, height: 2622 };
  server.bezel = null;
  server.simulators = [{ udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: false }];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input);
    if (path.endsWith("/shape")) return Response.json({ ok: true, ...server.shape });
    if (path.includes("/bezel?")) return Response.json({ ok: true, bezel: server.bezel });
    if (init?.method !== "POST") return Response.json({ ok: true, simulators: server.simulators });
    requests.push({ path, body: JSON.parse(String(init.body)) });
    if (path.endsWith("/boot")) server.simulators = server.simulators.map((entry) => ({ ...entry, booted: true }));
    if (path.endsWith("/repair")) server.simulators = server.simulators.map((entry) => ({ ...entry, touchBlocked: false }));
    return Response.json({ ok: true });
  });
});

afterEach(() => void delete window.agentControl);

function show(interactive = true, onCanvas = vi.fn()) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <div onPointerDown={onCanvas}>
        <SimulatorScreen udid={PHONE} name="iPhone 18 Pro" interactive={interactive} onFreeze={async () => undefined} />
      </div>
    </QueryClientProvider>,
  );
  return client;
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
    server.bezel = { image: "data:image/png;base64,Ym9keQ==", mask: "data:image/png;base64,bWFzaw==", width: 500, height: 800, screen: { x: 50, y: 40, width: 400, height: 720 } };
    show();
    await phone();
    const device = screen.getByTestId("simulator-device");
    await waitFor(() => expect(device.querySelector("img[alt='']")?.getAttribute("src")).toBe(server.bezel?.image));
    const { style } = await phone();
    expect([style.left, style.top, style.width, style.height]).toEqual(["10%", "5%", "80%", "90%"]);
    expect(style.maskImage).toContain("bWFzaw==");
    expect(requests).toEqual([]);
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

  it("does not boot again one that a person turns off while it is shown, but offers to", async () => {
    const client = show();
    await phone();
    server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false }));
    await client.invalidateQueries({ queryKey: ["simulators"] });
    const start = await screen.findByRole("button", { name: "켜기" });
    expect(requests).toEqual([]);
    fireEvent.click(start);
    expect(await screen.findByRole("img", { name: "iPhone 18 Pro 화면" })).toBeTruthy();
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

  it("folds and opens only a simulator that has a hinge", async () => {
    show();
    await phone();
    expect(screen.queryByRole("button", { name: "접기" })).toBeNull();
    cleanup();
    server.shape = { rotation: 90, width: 2007, height: 2853, hinge: 180 };
    show();
    fireEvent.click(await screen.findByRole("button", { name: "접기" }));
    await waitFor(() => expect(requests).toEqual([{ path: `/api/simulators/${PHONE}/fold`, body: { degrees: 0 } }]));
  });

  it("offers to connect touch when Device Hub took it, and warns that apps close", async () => {
    server.simulators = [{ udid: PHONE, name: "iPhone 18 Pro", os: "iOS 27.2", booted: true, touchBlocked: true }];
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
