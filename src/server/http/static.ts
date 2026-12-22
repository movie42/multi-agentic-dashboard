import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";

/** Serves the Vite build: a file when one matches, otherwise index.html, which picks the page from the address. */
export function serveWebFiles(app: Hono, webRoot: string): void {
  const files = serveStatic({ root: webRoot });
  const page = serveStatic({ root: webRoot, path: "index.html" });
  const isApi = (pathname: string) => pathname === "/api" || pathname.startsWith("/api/");
  // The page shell names the hashed asset files of the current build, so a stale copy would load the previous build.
  // Set on the finished response: "/" matches a real file and never reaches `page`, and a header set in serveStatic's
  // onFound is lost outside the Node adapter, because onFound runs after the response is built.
  app.get("*", async (c, next) => {
    await next();
    if (!isApi(c.req.path) && c.res.headers.get("Content-Type")?.startsWith("text/html")) c.header("Cache-Control", "no-cache");
  });
  app.get("*", (c, next) => (isApi(c.req.path) ? next() : files(c, next)));
  // Only page addresses get index.html; a missing file (an asset of a previous build) falls through to 404.
  const isPage = (pathname: string) => !isApi(pathname) && !path.posix.basename(pathname).includes(".");
  app.get("*", (c, next) => (isPage(c.req.path) ? page(c, next) : next()));
}
