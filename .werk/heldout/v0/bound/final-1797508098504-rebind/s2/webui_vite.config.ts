// A client build for this checkout whose node_modules lacks the client packages: they come from .werk-heldout/deps. Output: $WERK_HELDOUT_DIST.
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const heldout = join(here, "..");
const repo = join(heldout, "..");
const deps = join(heldout, "deps", "node_modules");
const fromDeps = {
  name: "heldout-deps",
  enforce: "pre" as const,
  async resolveId(this: any, id: string, importer: string | undefined, options: any) {
    if (!importer || importer.includes("/deps/node_modules/")) return null;
    if (!/^(react|react-dom|clsx|tailwind-merge|@radix-ui\/react-tabs)(\/|$)/.test(id)) return null;
    return this.resolve(id, join(deps, "x.js"), { ...options, skipSelf: true });
  },
};
const paths = JSON.parse(readFileSync(join(heldout, "m25_tsconfig.json"), "utf8")).compilerOptions.paths as Record<string, string[]>;
const alias = Object.entries(paths)
  .filter(([k]) => k.startsWith("@werk/") && !k.includes("/server") && !k.includes("/contract"))
  .map(([k, v]) => ({ find: new RegExp(`^${k.replace("/", "\\/")}$`), replacement: join(heldout, v[0] as string) }));

export default defineConfig({
  root: join(repo, "client"),
  appType: "custom",
  plugins: [fromDeps, react(), tailwindcss()],
  resolve: { alias },
  server: { fs: { allow: [repo, heldout] } },
  build: { outDir: process.env.WERK_HELDOUT_DIST as string, emptyOutDir: true },
});
