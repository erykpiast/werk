// A client build for the v0/23 tests. The checkout's node_modules lacks the workspace links and the React packages,
// so the imports resolve to the sources and to the held-out deps folder. The output folder comes from WERK_U23_DIST.
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const deps = join(here, "deps", "node_modules");
const src = (p: string) => join(repo, p);

export default defineConfig({
  root: src("client"),
  appType: "custom",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@werk\/headless$/, replacement: src("headless/src/index.ts") },
      { find: /^@werk\/markdown$/, replacement: src("core/markdown/src/index.ts") },
      { find: /^@werk\/wire$/, replacement: src("core/wire/src/index.ts") },
      { find: /^@werk\/map$/, replacement: src("core/map/logic/src/index.ts") },
      { find: /^react$/, replacement: join(deps, "react/index.js") },
      { find: /^react\/(.*)$/, replacement: `${deps}/react/$1` },
      { find: /^react-dom$/, replacement: join(deps, "react-dom/index.js") },
      { find: /^react-dom\/(.*)$/, replacement: `${deps}/react-dom/$1` },
      { find: /^@radix-ui\/react-tabs$/, replacement: join(deps, "@radix-ui/react-tabs") },
      { find: /^clsx$/, replacement: join(deps, "clsx") },
      { find: /^tailwind-merge$/, replacement: join(deps, "tailwind-merge") },
    ],
  },
  server: { fs: { allow: [repo] } },
  build: { outDir: process.env.WERK_U23_DIST as string, emptyOutDir: true },
});
