import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Simulator } from "@/common/simulator/types";
import { DevicesOn } from "./DevicesOn";

const device = (udid: string, name: string, os: string, more: Partial<Simulator> = {}): Simulator => ({ udid, name, os, booted: true, touchBlocked: false, keptOff: false, ...more });
const server = { devices: [] as Simulator[], refuses: false, asked: [] as string[] };

beforeEach(() => {
  Object.assign(server, {
    refuses: false,
    asked: [],
    devices: [
      device("SHOWN", "iPhone 18 Pro", "iOS 27.2", { onCanvas: true }),
      device("android:Fold", "Galaxy Fold", "Android 16"),
      device("STUCK", "iPad mini", "iOS 26.5", { booted: false, busy: true }),
      device("OFF", "iPhone 17", "iOS 27.2", { booted: false }),
    ],
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (init?.method !== "POST") return Response.json({ ok: true, simulators: server.devices });
    server.asked.push(String(input));
    if (server.refuses) return Response.json({ ok: false, error: "에뮬레이터를 끄지 못했어요" }, { status: 500 });
    server.devices = server.devices.filter(({ udid }) => !String(input).includes(udid));
    return Response.json({ ok: true });
  });
});

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DevicesOn />
    </QueryClientProvider>,
  );
const button = (count: number) => screen.findByRole("button", { name: `켜진 기기 ${count}` });
const open = async (count: number) => {
  show();
  fireEvent.click(await button(count));
  return within(screen.getByRole("dialog", { name: "켜진 기기" }));
};

describe("the devices that are on", () => {
  it("lists the ones no card shows first, and says which are not ready", async () => {
    const list = await open(3);
    expect(list.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Galaxy FoldAndroid 16 · 캔버스에 없음끄기",
      "iPad miniiOS 26.5 · 캔버스에 없음 · 켜지거나 꺼지는 중끄기",
      "iPhone 18 ProiOS 27.2 · 캔버스에 있음끄기",
    ]);
  });

  it("turns off the one asked for, and it leaves the list", async () => {
    const list = await open(3);
    fireEvent.click(list.getByRole("button", { name: "Galaxy Fold 끄기" }));
    await button(2);
    expect(server.asked).toEqual(["/api/simulators/android:Fold/shutdown"]);
    expect(list.queryByText("Galaxy Fold")).toBeNull();
  });

  it("says why one could not be turned off", async () => {
    server.refuses = true;
    const list = await open(3);
    fireEvent.click(list.getByRole("button", { name: "Galaxy Fold 끄기" }));
    expect((await list.findByRole("alert")).textContent).toBe("에뮬레이터를 끄지 못했어요");
  });

  it("cannot be opened while nothing is on", async () => {
    server.devices = [device("OFF", "iPhone 17", "iOS 27.2", { booted: false })];
    show();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(await button(0)).toHaveProperty("disabled", true);
  });
});
