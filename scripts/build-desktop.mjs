import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { packager } from "@electron/packager";
import { copyPackage } from "./serverPackages.mjs";

const root = process.cwd();
const dist = path.join(root, "dist");
const stage = path.join(dist, "desktop-stage");
const serverBuild = path.join(root, "dist", "server");

function readTokens() {
  const css = readFileSync(path.join(root, "src", "client", "app", "globals.css"), "utf8");
  const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
  const tokens = {};
  for (const match of rootBlock.matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens[match[1]] = match[2].trim();
  return tokens;
}

function buildIcon() {
  const tokens = readTokens();
  const iconDir = path.join(dist, "icon");
  const iconset = path.join(iconDir, "sia.iconset");
  rmSync(iconDir, { recursive: true, force: true });
  mkdirSync(iconset, { recursive: true });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="100" y="100" width="824" height="824" rx="184" fill="${tokens["--fg"]}"/>
  <circle cx="512" cy="330" r="92" fill="${tokens["--st-ask"]}"/>
  <circle cx="512" cy="560" r="92" fill="${tokens["--st-now"]}"/>
  <rect x="300" y="700" width="424" height="40" rx="20" fill="${tokens["--st-done"]}"/>
</svg>`;
  const svgPath = path.join(iconDir, "icon.svg");
  writeFileSync(svgPath, svg);
  const png = path.join(iconDir, "icon.png");
  execFileSync("sips", ["-s", "format", "png", svgPath, "--out", png], { stdio: "ignore" });
  if (!existsSync(png)) throw new Error("icon render failed (sips produced no PNG)");

  for (const size of [16, 32, 128, 256, 512]) {
    execFileSync("sips", ["-z", String(size), String(size), png, "--out", path.join(iconset, `icon_${size}x${size}.png`)], { stdio: "ignore" });
    execFileSync("sips", ["-z", String(size * 2), String(size * 2), png, "--out", path.join(iconset, `icon_${size}x${size}@2x.png`)], { stdio: "ignore" });
  }
  const icns = path.join(iconDir, "sia.icns");
  execFileSync("iconutil", ["-c", "icns", iconset, "-o", icns]);
  return icns;
}

if (!existsSync(path.join(serverBuild, "server.mjs"))) {
  throw new Error("missing dist/server/server.mjs — run `bun run build` first");
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(serverBuild, path.join(stage, "server"), { recursive: true });
// The bundle leaves typescript out: the symbol lookup reads its lib.*.d.ts files from disk, next to the package.
const typescriptDir = path.join("node_modules", "typescript");
for (const entry of ["package.json", "lib"]) {
  cpSync(path.join(root, typescriptDir, entry), path.join(stage, "server", typescriptDir, entry), { recursive: true });
}
// Run as a program of its own to show a simulator, so it is not in the bundle either.
copyPackage(root, path.join(stage, "server"), "serve-sim");
// Put on an Android emulator to show its screen.
cpSync(path.join(root, "vendor", "scrcpy"), path.join(stage, "server", "vendor", "scrcpy"), { recursive: true });
cpSync(path.join(root, "desktop", "main.mjs"), path.join(stage, "main.mjs"));
cpSync(path.join(root, "desktop", "pageShortcut.mjs"), path.join(stage, "pageShortcut.mjs"));
cpSync(path.join(root, "desktop", "appId.mjs"), path.join(stage, "appId.mjs"));
cpSync(path.join(root, "desktop", "simulatorScreens.mjs"), path.join(stage, "simulatorScreens.mjs"));
// Node's own headers sit next to the node that runs this script; the module uses only the stable Node-API.
execFileSync("xcrun", ["clang++", "-std=c++17", "-fobjc-arc", "-O2", "-bundle", "-undefined", "dynamic_lookup", `-I${path.join(realpathSync(process.execPath), "..", "..", "include", "node")}`, "-framework", "Foundation", "-framework", "IOSurface", path.join(root, "desktop", "native", "simulatorSurface.mm"), "-o", path.join(stage, "simulatorSurface.node")], { stdio: "inherit" });
cpSync(path.join(root, "desktop", "preload.cjs"), path.join(stage, "preload.cjs"));

const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
writeFileSync(
  path.join(stage, "package.json"),
  JSON.stringify({ name: "sia", productName: "sia", version: pkg.version, main: "main.mjs" }, null, 2),
);

const git = (args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim() || null;
  } catch (error) {
    console.warn("[build-desktop] git", args.join(" "), error.message);
    return null;
  }
};
const commit = git(["rev-parse", "HEAD"]);
if (commit) {
  const branch = git(["symbolic-ref", "--short", "-q", "HEAD"]);
  writeFileSync(path.join(stage, "server", "build-info.json"), JSON.stringify({ commit, branch, builtAt: Date.now() }, null, 2));
}

/** A codesigning identity (its SHA-1 or name, as `security find-identity -v -p codesigning` lists it), from the environment or the untracked `.env.desktop`. */
function signingIdentity() {
  const fromEnv = process.env.SIA_SIGN_IDENTITY ?? process.env.AGENT_CONTROL_SIGN_IDENTITY;
  if (fromEnv) return fromEnv;
  const file = path.join(root, ".env.desktop");
  if (!existsSync(file)) return null;
  const line = readFileSync(file, "utf8").match(/^(?:SIA|AGENT_CONTROL)_SIGN_IDENTITY=(.+)$/m);
  return line?.[1]?.trim().replace(/^["']|["']$/g, "") || null;
}

const daemonEntry = path.join(root, "daemon", "main.ts");
if (!existsSync(daemonEntry)) throw new Error(`missing ${daemonEntry}`);
// The daemon runs on bun: its terminals use Bun's own pseudo-terminal, which node-pty cannot stand in for there.
const bunCandidates = [process.env.RUNNER_RUNTIME, path.join(homedir(), ".bun", "bin", "bun"), "/opt/homebrew/bin/bun", "/usr/local/bin/bun"];
const runtime = bunCandidates.find((file) => file && existsSync(file));
if (!runtime) throw new Error(`the session runner daemon runs on bun, and no bun was found in ${bunCandidates.filter(Boolean).join(", ")}`);
writeFileSync(path.join(stage, "runner.json"), JSON.stringify({ runtime, daemonEntry }, null, 2));

const electronVersion = JSON.parse(readFileSync(path.join(root, "node_modules", "electron", "package.json"), "utf8")).version;
const icon = buildIcon();

const [appPath] = await packager({
  dir: stage,
  out: dist,
  name: "sia",
  platform: "darwin",
  arch: process.arch,
  electronVersion,
  icon,
  overwrite: true,
  prune: false,
  asar: false,
  // Kept from before the app became sia: macOS ties folder permissions and notifications to the bundle id.
  appBundleId: "local.agent-control",
  appCategoryType: "public.app-category.developer-tools",
});

const appBundle = path.join(appPath, "sia.app");
// The packaged binary keeps Electron's linker signature (identifier "Electron"), and macOS refuses
// notifications whose signing identifier does not match the bundle id, so it is always re-signed.
// macOS also ties folder permissions to the signature: an ad-hoc one is new on every build, so each
// build asked again. A keychain certificate keeps the signature (bundle id + certificate) the same.
const identity = signingIdentity();
if (!identity) console.warn(`[build-desktop] no signing identity in SIA_SIGN_IDENTITY or .env.desktop — ad-hoc signing, so macOS will ask for folder access again after this build`);
execFileSync("codesign", ["--force", "--deep", "--sign", identity ?? "-", appBundle]);

console.log(`built ${appBundle}`);
