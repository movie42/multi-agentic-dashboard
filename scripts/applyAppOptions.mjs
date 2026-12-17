/**
 * Options of scripts/apply-app.mjs. The in-app button runs it bare; `bun run desktop:redeploy` adds
 * --from-main and --restart-daemon. --relaunch-only is the detached second half that a daemon restart hands off to.
 */
export function parseApplyArgs(argv) {
  return {
    fromMain: argv.includes("--from-main"),
    restartDaemon: argv.includes("--restart-daemon"),
    relaunchOnly: argv.includes("--relaunch-only"),
  };
}

/** Why `--from-main` cannot pull here, or null. The daemon runs from this checkout, so it must hold main as merged. */
export function mainCheckoutProblem({ branch, changedFiles }) {
  if (branch !== "main") return `this checkout is on ${branch || "a detached HEAD"}, not main — switch to main first`;
  if (changedFiles.length > 0) return `this checkout has uncommitted changes: ${changedFiles.join(", ")}`;
  return null;
}

/** Paths in `git status --porcelain` output; each line is two status letters, a space, then the path. */
export function changedFilesOf(porcelain) {
  return porcelain
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3));
}
