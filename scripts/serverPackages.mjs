import { cpSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** Copies an installed package, and every package it needs, from `root`'s node_modules into `target`'s. */
export function copyPackage(root, target, name, copied = new Set()) {
  if (copied.has(name)) return;
  copied.add(name);
  const at = path.join("node_modules", name);
  if (!existsSync(path.join(root, at, "package.json"))) throw new Error(`missing package ${name} — run \`bun install\` first`);
  cpSync(path.join(root, at), path.join(target, at), { recursive: true });
  const { dependencies = {} } = JSON.parse(readFileSync(path.join(root, at, "package.json"), "utf8"));
  for (const needed of Object.keys(dependencies)) {
    // A version of its own came along with the package's folder.
    if (!existsSync(path.join(root, at, "node_modules", needed))) copyPackage(root, target, needed, copied);
  }
}
