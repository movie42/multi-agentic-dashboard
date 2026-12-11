import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";

/** Serves the Vite build: a file when one matches, otherwise index.html, which picks the page from the address. */
export function serveWebFiles(app: Hono, webRoot: string): void {
  const files = serveStatic({ root: webRoot });
  // The page shell names the hashed asset files of the current build, so a stale copy would load the previous build.
  const page = serveStatic({ root: webRoot, path: "index.html", onFound: (_path, c) => c.header("Cache-Control", "no-cache") });
  const isApi = (pathname: string) => pathname === "/api" || pathname.startsWith("/api/");
  app.get("*", (c, next) => (isApi(c.req.path) ? next() : files(c, next)));
  // Only page addresses get index.html; a missing file (an asset of a previous build) falls through to 404.
  const isPage = (pathname: string) => !isApi(pathname) && !path.posix.basename(pathname).includes(".");
  app.get("*", (c, next) => (isPage(c.req.path) ? page(c, next) : next()));
}
