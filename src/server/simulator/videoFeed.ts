import type { ScrcpyPacket } from "@/common/simulator/scrcpyStream";

export interface VideoFeed {
  push: (packet: ScrcpyPacket) => void;
  open: () => ReadableStream<Uint8Array>;
  /** Ends every stream. */
  end: () => void;
}

interface Viewer {
  controller: ReadableStreamDefaultController<Uint8Array>;
  /** Until the video starts over: it just came, or it missed a packet and can use none of the next. */
  waits: boolean;
}

const RESET_AGAIN_MS = 1000;
/** What a viewer may lag behind, about four seconds of a busy screen. */
const ROOM_BYTES = 4_000_000;

/** One video for any number of viewers; each gets it from a whole picture on. */
export function createVideoFeed({ reset, room = ROOM_BYTES }: { reset: () => void; room?: number }): VideoFeed {
  const viewers = new Set<Viewer>();
  const asked: { again: ReturnType<typeof setTimeout> | null } = { again: null };
  const hasRoom = ({ controller }: Viewer) => (controller.desiredSize ?? 0) > 0;
  const settle = () => {
    if (asked.again) clearTimeout(asked.again);
    asked.again = null;
  };
  const startOver = () => {
    settle();
    reset();
    // A screen that is only just starting does not hear it.
    asked.again = setTimeout(() => {
      asked.again = null;
      if ([...viewers].some((viewer) => viewer.waits && hasRoom(viewer))) startOver();
    }, RESET_AGAIN_MS);
  };

  return {
    push: (packet) => {
      if (packet.kind === "session") settle();
      viewers.forEach((viewer) => {
        if (packet.kind === "session" && hasRoom(viewer)) viewer.waits = false;
        else if (!viewer.waits && !hasRoom(viewer)) viewer.waits = true;
        if (!viewer.waits) viewer.controller.enqueue(packet.bytes);
      });
    },
    open: () => {
      const opened: { viewer: Viewer | null } = { viewer: null };
      return new ReadableStream<Uint8Array>(
        {
          start: (controller) => {
            opened.viewer = { controller, waits: true };
            viewers.add(opened.viewer);
            startOver();
          },
          // Runs when the viewer took enough to have room again.
          pull: () => {
            if (opened.viewer?.waits && !asked.again) startOver();
          },
          cancel: () => {
            if (opened.viewer) viewers.delete(opened.viewer);
          },
        },
        new ByteLengthQueuingStrategy({ highWaterMark: room }),
      );
    },
    end: () => {
      settle();
      viewers.forEach(({ controller }) => controller.close());
      viewers.clear();
    },
  };
}
