import { Hono } from "hono";
import { isAllowedRequest } from "@/server/security/origin";
import { serveWebFiles } from "./static";

export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  handler: (request: Request, params: Record<string, string>) => Response | Promise<Response>;
}

export function createApp(routes: Route[], options: { webRoot?: string } = {}): Hono {
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    const { method, headers } = c.req.raw;
    if (isAllowedRequest(method, c.req.path, headers)) return next();
    console.warn("[http] blocked", method, c.req.path, headers.get("origin"), headers.get("host"));
    return c.json({ ok: false, error: "forbidden origin" }, 403);
  });

  for (const route of routes) {
    app.on(route.method, route.path, (c) => route.handler(c.req.raw, c.req.param()));
  }

  if (options.webRoot) serveWebFiles(app, options.webRoot);

  app.notFound((c) => c.json({ ok: false, error: "not found" }, 404));
  app.onError((error, c) => {
    console.error("[http]", c.req.method, c.req.path, error);
    return c.json({ ok: false, error: error.message }, 500);
  });

  return app;
}
