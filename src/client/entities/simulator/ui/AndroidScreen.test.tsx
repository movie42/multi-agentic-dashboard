import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenShape, Simulator } from "@/common/simulator/types";
import { AndroidScreen } from "./AndroidScreen";

const FOLD = "android:Galaxy_Fold";
const inner = { width: 2448, height: 1848 };
const cover = { width: 1248, height: 1972 };
const requests: { path: string; body: unknown }[] = [];
const server = { simulators: [] as Simulator[], shape: { rotation: 0, ...inner } as ScreenShape };
const video = vi.hoisted(() => ({ played: [] as { on: { picture: (picture: unknown) => void; end: (error: Error | null) => void }; stop: () => void }[] }));
vi.mock("../model/androidVideo", () => ({
  playAndroidVideo: (_url: string, on: (typeof video.played)[number]["on"]) => {
    const entry = { on, stop: vi.fn() };
    video.played.push(entry);
    return entry;
  },
}));

beforeEach(() => {
  requests.length = 0;
  video.played.length = 0;
  server.shape = { rotation: 0, ...inner, turned: 0, hinge: 180, panels: { inner, cover } };
  server.simulators = [{ udid: FOLD, name: "Galaxy Fold", os: "Android 16", booted: true, touchBlocked: false, keptOff: false, serial: "emulator-5554" }];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input);
    if (path.endsWith("/shape")) return Response.json({ ok: true, ...server.shape });
    if (init?.method !== "POST") return Response.json({ ok: true, simulators: server.simulators });
    requests.push({ path: path.slice(`/api/simulators/${FOLD}/`.length), body: JSON.parse(String(init.body)) });
    if (path.endsWith("/recording/stop")) return Response.json({ ok: true, path: "/kept/recording.mp4", seconds: 4 });
    if (path.endsWith("/fold")) server.shape = { ...server.shape, ...cover, hinge: 0 };
    if (path.endsWith("/boot")) server.simulators = server.simulators.map((entry) => ({ ...entry, booted: true, keptOff: false }));
    if (path.endsWith("/shutdown")) server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false, keptOff: true }));
    return Response.json({ ok: true });
  });
});

function show({ interactive = true, onCanvas = vi.fn() } = {}) {
  const on = { onFreeze: vi.fn(async () => undefined), onScreenshot: vi.fn(async () => undefined), onRecorded: vi.fn() };
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <div onPointerDown={onCanvas}>
        <AndroidScreen udid={FOLD} name="Galaxy Fold" interactive={interactive} {...on} />
      </div>
    </QueryClientProvider>,
  );
  return { ...on, ...view };
}

const picture = (size: { width: number; height: number }) => ({ displayWidth: size.width, displayHeight: size.height });

/** Presses at a place of a part of the screen, in shares of that part. */
function press(part: Element, x: number, y: number, type: "pointerDown" | "pointerUp" = "pointerDown") {
  Object.defineProperties(part, { clientWidth: { value: 100, configurable: true }, clientHeight: { value: 200, configurable: true } });
  const event = new MouseEvent(type.toLowerCase(), { bubbles: true, button: 0 });
  Object.defineProperties(event, { offsetX: { value: x * 100 }, offsetY: { value: y * 200 } });
  fireEvent(part, event);
}

describe("AndroidScreen", () => {
  it("sends a press on either half to its place on the whole screen, and not to the canvas", async () => {
    const onCanvas = vi.fn();
    show({ onCanvas });
    press(await screen.findByTestId("android-flap"), 0.5, 0.25);
    await waitFor(() => expect(requests).toEqual([{ path: "touch", body: { touches: [{ type: "begin", x: 0.25, y: 0.25 }] } }]));
    press(screen.getByTestId("android-flap"), 0.5, 0.25, "pointerUp");
    press(screen.getByTestId("android-still"), 0.5, 0.25);
    await waitFor(() => expect(requests.at(-1)?.body).toEqual({ touches: [{ type: "begin", x: 0.75, y: 0.25 }] }));
    expect(onCanvas).not.toHaveBeenCalled();
  });

  it("closes the body when it is folded, and then takes presses on the outer panel", async () => {
    show();
    const flap = await screen.findByTestId("android-fold");
    expect(flap.style.transform).toBe("rotateY(0deg)");
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    await waitFor(() => expect(flap.style.transform).toBe("rotateY(180deg)"));
    expect(flap.style.transition).toContain("transform");
    expect(requests).toEqual([{ path: "fold", body: { degrees: 0 } }]);
    press(screen.getByTestId("android-cover"), 0.5, 0.5);
    await waitFor(() => expect(requests.at(-1)).toEqual({ path: "touch", body: { touches: [{ type: "begin", x: 0.5, y: 0.5 }] } }));
  });

  it("offers no fold for one without a hinge", async () => {
    server.shape = { rotation: 0, width: 1080, height: 2400, turned: 0 };
    show();
    await screen.findByTestId("android-still");
    expect(screen.queryByRole("button", { name: "접기" })).toBeNull();
    expect(screen.queryByTestId("android-fold")).toBeNull();
  });

  it("presses Android's own buttons", async () => {
    show();
    await screen.findByTestId("android-still");
    for (const name of ["뒤로", "홈 화면", "앱 전환", "잠금"]) fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(requests.map(({ body }) => body)).toEqual([{ key: "back" }, { key: "home" }, { key: "app_switcher" }, { page: 12, usage: 48 }]));
    fireEvent.click(screen.getByRole("button", { name: "돌리기" }));
    await waitFor(() => expect(requests.at(-1)?.path).toBe("turn"));
  });

  it("captures the picture that shows, at its own size", async () => {
    const { onScreenshot, onFreeze } = show();
    await screen.findByTestId("android-still");
    act(() => video.played[0]?.on.picture(picture(cover)));
    fireEvent.click(screen.getByRole("button", { name: "화면 캡처" }));
    fireEvent.click(screen.getByRole("button", { name: "화면 멈추고 코멘트 달기" }));
    [onScreenshot, onFreeze].forEach((take) => expect(take).toHaveBeenCalledWith(expect.objectContaining(cover), 0));
  });

  it("opens the screen again when it broke off", async () => {
    show();
    await waitFor(() => expect(video.played).toHaveLength(1));
    act(() => video.played[0]?.on.end(null));
    expect(await screen.findByText("화면이 끊겼어요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 연결" }));
    await waitFor(() => expect(video.played).toHaveLength(2));
    act(() => video.played[1]?.on.picture(picture(inner)));
    expect(screen.queryByText("화면이 끊겼어요")).toBeNull();
  });

  it("closes the screen when the card goes away", async () => {
    const { unmount } = show();
    await waitFor(() => expect(video.played).toHaveLength(1));
    unmount();
    expect(video.played[0]?.stop).toHaveBeenCalled();
  });

  it("turns it off from the card, leaves it off, and turns it on again", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "에뮬레이터 끄기" }));
    expect(await screen.findByText("에뮬레이터가 꺼져 있어요")).toBeTruthy();
    expect(requests.map(({ path }) => path)).toEqual(["shutdown"]);
    fireEvent.click(screen.getByRole("button", { name: "켜기" }));
    expect(await screen.findByTestId("android-still")).toBeTruthy();
  });

  it("turns one on that is off without a person having asked for it", async () => {
    server.simulators = server.simulators.map((entry) => ({ ...entry, booted: false }));
    show();
    await waitFor(() => expect(requests.map(({ path }) => path)).toEqual(["boot"]));
  });

  it("records and hands the movie over", async () => {
    server.shape = { ...server.shape, recordingSince: Date.now() };
    const { onRecorded } = show();
    fireEvent.click(await screen.findByRole("button", { name: "녹화 끝내기" }));
    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith({ path: "/kept/recording.mp4", seconds: 4 }));
  });
});
