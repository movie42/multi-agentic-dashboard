import { spawnSync } from "node:child_process";
import type { SecretRef } from "@/common/runner/types";

const SERVICE = "sia-canvas";

type Run = (args: string[]) => { status: number | null; stdout: string };

/** macOS `security` CLI; argv instead of a shell, so a value never goes through shell quoting. */
const security: Run = (args) => {
  const result = spawnSync("/usr/bin/security", args, { encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "" };
};

const account = (ref: SecretRef) => `${ref.item}:${ref.key}`;

/** Canvas secret values in the login keychain, one entry per note and key. */
export class Keychain {
  constructor(private readonly run: Run = security) {}

  set(ref: SecretRef, value: string): void {
    const result = this.run(["add-generic-password", "-U", "-s", SERVICE, "-a", account(ref), "-w", value]);
    if (result.status !== 0) throw new Error(`키체인에 ${ref.key}를 저장하지 못했어요`);
  }

  get(ref: SecretRef): string | null {
    const result = this.run(["find-generic-password", "-s", SERVICE, "-a", account(ref), "-w"]);
    return result.status === 0 ? result.stdout.replace(/\n$/, "") : null;
  }

  remove(ref: SecretRef): void {
    this.run(["delete-generic-password", "-s", SERVICE, "-a", account(ref)]);
  }
}
