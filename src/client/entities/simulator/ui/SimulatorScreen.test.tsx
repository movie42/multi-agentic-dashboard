import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Simulator } from "@/common/simulator/types";
import { SimulatorScreen } from "./SimulatorScreen";

const PHONE = "D9BEC55E-CFFD-437C-86D9-1474AA7074DD";
const requests: { path: string; body: unknown }[] = [];
const server = { simulators: [] as Simulator[], rotation: 0 };

beforeEach(() => {
  requests.length = 0;
  server.rotation = 0;
  server.simulators = [{ udid: PHONE, name: "iPhone 18 Pro", touchBlocked: false }];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input);
    if (path.endsWith("/rotation")) return Response.json({ ok: true, rotation: server.rotation });
    if (init?.method !== "POST") return Response.json({ ok: true, simulators: server.simulators });
    requests.push({ path, body: JSON.parse(String(init.body)) });
    if (path.endsWith("/repair")) server.simulators = server.simulators.map((entry) => ({ ...entry, touchBlocked: false }));
    return Response.json({ ok: true });
  });
});

function show(interactive = true) {
  const onCanvas = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <div onPointerDown={onCanvas}>
        <SimulatorScreen udid={PHONE} name="iPhone 18 Pro" interactive={interactive} />
      </div>
    </QueryClientProvider>,
  );
  return onCanvas;
}

async function phone() {
  const image = await screen.findByRole("img", { name: "iPhone 18 Pro 화면" });
  // Drawn at half zoom, away from the window's corner.
  image.getBoundingClientRect = () => new DOMRect(100, 50, 200, 400);
  return image;
}

describe("SimulatorScreen", () => {
  it("sends a press to the same spot of the screen at any zoom, and not to the canvas", async () => {
    const onCanvas = show();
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
    server.rotation = 90;
    show();
    const image = await phone();
    await waitFor(() => expect(image.style.transform).toContain("rotate(90deg)"));
    image.getBoundingClientRect = () => new DOMRect(0, 0, 400, 200);
    fireEvent.pointerDown(image, { button: 0, clientX: 300, clientY: 20, pointerId: 1 });
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]?.body).toEqual({ touches: [{ type: "begin", x: 0.1, y: 0.25 }] });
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
    const onCanvas = show(false);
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

  it("offers to connect touch when Device Hub took it, and warns that apps close", async () => {
    server.simulators = [{ udid: PHONE, name: "iPhone 18 Pro", touchBlocked: true }];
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
