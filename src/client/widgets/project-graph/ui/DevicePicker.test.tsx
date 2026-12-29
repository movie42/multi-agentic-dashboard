import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DevicePicker } from "./DevicePicker";

const device = (udid: string, name: string, os: string, booted = false) => ({ udid, name, os, booted, touchBlocked: false, keptOff: false });
const DEVICES = [
  device("A", "iPhone 18 Pro", "iOS 27.2", true),
  device("android:Galaxy_Z_Fold8", "Galaxy Z Fold8", "Android 16"),
  device("B", "iPad mini", "iOS 26.5"),
];

const onPick = vi.fn();
const rows = (section: string) => within(screen.getByRole("region", { name: section })).getAllByRole("button").map((row) => row.textContent);
const search = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name: "기기 찾기" }), { target: { value: text } });

beforeEach(async () => {
  onPick.mockClear();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ ok: true, simulators: DEVICES }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DevicePicker onPick={onPick} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: /iPhone 18 Pro/ });
});

describe("the list of devices", () => {
  it("keeps Android and iOS apart", () => {
    expect(rows("Android")).toEqual(["Galaxy Z Fold8 Android 16 · 꺼짐"]);
    expect(rows("iOS")).toEqual(["iPhone 18 Pro iOS 27.2", "iPad mini iOS 26.5 · 꺼짐"]);
  });

  it("shows only the kind a person filters by", () => {
    fireEvent.click(screen.getByRole("button", { name: "Android" }));
    expect(screen.queryByRole("region", { name: "iOS" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    expect(screen.getByRole("region", { name: "iOS" })).toBeTruthy();
  });

  it("finds by every word, in the name or the version, whatever the case", () => {
    search("galaxy 16");
    expect(rows("Android")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "iOS" })).toBeNull();
    search(" 26.5 IPAD ");
    expect(rows("iOS")).toEqual(["iPad mini iOS 26.5 · 꺼짐"]);
  });

  it("says so when nothing matches", () => {
    search("없는 기기");
    expect(screen.getByText("맞는 기기가 없어요")).toBeTruthy();
  });

  it("hands over the one a person picks", () => {
    search("fold");
    fireEvent.click(screen.getByRole("button", { name: /Galaxy Z Fold8/ }));
    expect(onPick).toHaveBeenCalledWith({ udid: "android:Galaxy_Z_Fold8", name: "Galaxy Z Fold8" });
  });
});
