import path from "node:path";
import devServer from "@hono/vite-dev-server";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default defineConfig(({ isSsrBuild }) => {
  if (isSsrBuild) {
    // The API server bundle that Electron forks; see scripts/build-desktop.mjs.
    return {
      resolve: { alias },
      publicDir: false,
      // TypeScript stays outside the bundle: the symbol lookup reads lib.*.d.ts beside the typescript package on disk.
      ssr: { noExternal: true, external: ["typescript"] },
      build: {
        outDir: "dist/server",
        emptyOutDir: true,
        target: "node22",
        rolldownOptions: { output: { entryFileNames: "server.mjs" } },
      },
    };
  }
  return {
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      tailwindcss(),
      devServer({ entry: "src/server/http/dev.ts", exclude: [/^(?!\/api(\/|$))/], injectClientScript: false }),
    ],
    resolve: { alias },
    // The server bundle serves these files from web/ beside it.
    build: { outDir: "dist/server/web", emptyOutDir: true },
    server: { host: "127.0.0.1", port: 3100, strictPort: true },
  };
});
