import path from "node:path";
import { serve } from "@hono/node-server";
import { serverAddress } from "./address";
import { createApp } from "./app";
import { routes } from "./routes";

const { port, hostname } = serverAddress(process.env);
// `bun run build` writes the Vite build to web/ beside this bundle.
const webRoot = path.join(import.meta.dirname, "web");
const app = createApp(routes, { webRoot });

serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`[http] listening on http://${hostname}:${port}, web files from ${webRoot}`);
});
