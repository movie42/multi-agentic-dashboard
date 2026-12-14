import { describe, expect, it } from "vitest";
import { Keychain } from "./Keychain";

function setup(found: Record<string, string> = {}) {
  const calls: string[][] = [];
  const inputs: string[] = [];
  const keychain = new Keychain((args, input) => {
    calls.push(args);
    if (input !== undefined) inputs.push(input);
    const account = args[args.indexOf("-a") + 1] ?? "";
    if (args[0] === "find-generic-password") return found[account] === undefined ? { status: 44, stdout: "" } : { status: 0, stdout: `${found[account]}\n` };
    return { status: 0, stdout: "" };
  });
  return { keychain, calls, inputs };
}

describe("Keychain", () => {
  it("saves a value under the app's service through stdin, so no process list ever shows it", () => {
    const { keychain, calls, inputs } = setup();
    keychain.set({ item: "k", key: "API_TOKEN" }, 'a b"c');
    expect(calls[0]).toEqual(["-i"]);
    expect(calls[0]?.join(" ")).not.toContain("a b");
    expect(inputs[0]).toBe(`add-generic-password -U -s sia-canvas -a k:API_TOKEN -X ${Buffer.from('a b"c').toString("hex")}\n`);
  });

  it("reads a value without its trailing newline, and null when there is none", () => {
    const { keychain } = setup({ "k:API_TOKEN": "abc" });
    expect(keychain.get({ item: "k", key: "API_TOKEN" })).toBe("abc");
    expect(keychain.get({ item: "k", key: "OTHER" })).toBeNull();
  });

  it("removes a value", () => {
    const { keychain, calls } = setup();
    keychain.remove({ item: "k", key: "API_TOKEN" });
    expect(calls[0]).toEqual(["delete-generic-password", "-s", "sia-canvas", "-a", "k:API_TOKEN"]);
  });

  it("fails loudly when the keychain refuses to save", () => {
    const keychain = new Keychain(() => ({ status: 1, stdout: "" }));
    expect(() => keychain.set({ item: "k", key: "A" }, "v")).toThrow();
  });
});
