import { describe, expect, it } from "vitest";
import { daemonCommand } from "./spawnDaemon";

describe("daemonCommand", () => {
  it("runs the daemon entry on bun, found where bun installs itself", () => {
    const found = daemonCommand({}, "/repo", "/Users/me", (file) => file === "/Users/me/.bun/bin/bun");
    expect(found).toEqual({ file: "/Users/me/.bun/bin/bun", args: ["/repo/daemon/main.ts"] });
  });

  it("takes the runtime and entry the desktop app hands over", () => {
    const found = daemonCommand({ RUNNER_RUNTIME: "/opt/bun", RUNNER_DAEMON_ENTRY: "/app/daemon/main.ts" }, "/repo", "/Users/me", () => false);
    expect(found).toEqual({ file: "/opt/bun", args: ["/app/daemon/main.ts"] });
  });

  it("falls back to bun on the PATH", () => {
    expect(daemonCommand({}, "/repo", "/Users/me", () => false).file).toBe("bun");
  });
});
