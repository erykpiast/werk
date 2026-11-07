import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const repo = import.meta.dirname;

export default defineConfig({
  root: resolve(repo, "client"),
  plugins: [react()],
  build: { outDir: resolve(repo, "dist"), emptyOutDir: true },
});
