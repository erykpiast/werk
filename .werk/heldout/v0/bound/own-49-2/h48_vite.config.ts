// (v0/48 copy of k30_vite.config.ts with the aliases of every core package.) A build of the client for a checkout whose node_modules lacks the client's packages: the packages come from .werk-heldout/deps.
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const deps = join(here, "deps", "node_modules");
// Only the checkout's own files are sent to the deps folder: the packages in it resolve their own imports as usual.
const fromDeps = {
  name: "heldout-deps",
  enforce: "pre" as const,
  async resolveId(this: any, id: string, importer: string | undefined, options: any) {
    if (!importer || importer.includes("/deps/node_modules/")) return null;
    if (!/^(react|react-dom|clsx|tailwind-merge|@radix-ui\/[a-z-]+)(\/|$)/.test(id)) return null;
    return this.resolve(id, join(deps, "x.js"), { ...options, skipSelf: true });
  },
};

export default defineConfig({
  root: join(repo, "client"),
  appType: "custom",
  plugins: [fromDeps, react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@werk\/headless$/, replacement: join(repo, "headless/src/index.ts") },
      { find: /^@werk\/markdown$/, replacement: join(repo, "core/markdown/src/index.ts") },
      { find: /^@werk\/wire$/, replacement: join(repo, "core/wire/src/index.ts") },
      { find: /^@werk\/map$/, replacement: join(repo, "core/map/logic/src/index.ts") },
      { find: /^@werk\/chat$/, replacement: join(repo, "core/chat/logic/src/index.ts") },
      { find: /^@werk\/board$/, replacement: join(repo, "core/board/logic/src/index.ts") },
      { find: /^@werk\/build$/, replacement: join(repo, "core/build/logic/src/index.ts") },
      { find: /^@werk\/pipeline$/, replacement: join(repo, "core/pipeline/logic/src/index.ts") },
      { find: /^@werk\/tickets$/, replacement: join(repo, "core/tickets/logic/src/index.ts") },
    ],
  },
  server: { fs: { allow: [repo, here] } },
  build: { outDir: process.env.WERK_HELDOUT_DIST as string, emptyOutDir: true },
});
