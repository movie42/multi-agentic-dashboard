import { createApp } from "./app";
import { routes } from "./routes";

// vite.config.ts hands /api requests to this app while the Vite dev server serves the pages.
export default createApp(routes);
