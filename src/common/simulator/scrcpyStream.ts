export type ScrcpyPacket =
  /** The pictures after it have this size. */
  | { kind: "session"; width: number; height: number; bytes: Uint8Array }
  /** `time` in microseconds; a config packet holds what the decoder needs before the next key picture. */
  | { kind: "config" | "key" | "delta"; time: number; data: Uint8Array; bytes: Uint8Array };

const HEADER = 12;
/** The first byte's marks, as scrcpy 5 sets them. */
const SESSION = 0x80;
const CONFIG = 0x40;
const KEY = 0x20;
const TIME_MASK = (BigInt(1) << BigInt(61)) - BigInt(1);

function packetAt(bytes: Uint8Array): ScrcpyPacket | null {
  if (bytes.length < HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const marks = view.getUint8(0);
  if (marks & SESSION) return { kind: "session", width: view.getUint32(4), height: view.getUint32(8), bytes: bytes.slice(0, HEADER) };
  const end = HEADER + view.getUint32(8);
  if (bytes.length < end) return null;
  const whole = bytes.slice(0, end);
  return { kind: marks & CONFIG ? "config" : marks & KEY ? "key" : "delta", time: Number(view.getBigUint64(0) & TIME_MASK), data: whole.subarray(HEADER), bytes: whole };
}

/** Cuts scrcpy's video stream into its packets, however its bytes arrive. */
export function createPacketReader(): (chunk: Uint8Array) => ScrcpyPacket[] {
  const state = { rest: new Uint8Array(0) };
  return (chunk) => {
    const bytes = new Uint8Array(state.rest.length + chunk.length);
    bytes.set(state.rest);
    bytes.set(chunk, state.rest.length);
    const packets: ScrcpyPacket[] = [];
    // eslint-disable-next-line no-restricted-syntax -- a stream buffer
    let at = 0;
    // eslint-disable-next-line no-restricted-syntax -- a stream buffer
    for (let packet = packetAt(bytes); packet; packet = packetAt(bytes.subarray(at))) {
      packets.push(packet);
      at += packet.bytes.length;
    }
    state.rest = bytes.slice(at);
    return packets;
  };
}
