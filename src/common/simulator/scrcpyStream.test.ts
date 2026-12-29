import { expect, it } from "vitest";
import { createPacketReader } from "./scrcpyStream";

const session = [0x80, 0, 0, 0, 0, 0, 0x09, 0x90, 0, 0, 0x07, 0x38];
const packet = (flags: number, time: number, data: number[]) => [flags, 0, 0, 0, 0, 0, 0, time, 0, 0, 0, data.length, ...data];
const stream = Uint8Array.from([...session, ...packet(0x40, 0, [1, 2, 3]), ...packet(0x20, 5, [4]), ...packet(0, 9, [5, 6])]);
const told = (packets: ReturnType<ReturnType<typeof createPacketReader>>) => packets.map((entry) => (entry.kind === "session" ? [entry.width, entry.height] : [entry.kind, entry.time, ...entry.data]));
const EXPECTED = [[2448, 1848], ["config", 0, 1, 2, 3], ["key", 5, 4], ["delta", 9, 5, 6]];

it("tells the pictures apart however the stream is cut", () => {
  expect(told(createPacketReader()(stream))).toEqual(EXPECTED);
  const read = createPacketReader();
  expect(told([...stream].flatMap((byte) => read(Uint8Array.of(byte))))).toEqual(EXPECTED);
});

it("keeps each packet's own bytes, so they can be passed on as they came", () => {
  expect(createPacketReader()(stream).flatMap(({ bytes }) => [...bytes])).toEqual([...stream]);
});
