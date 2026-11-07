import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const repo = import.meta.dirname;

export default defineConfig({
  root: resolve(repo, "client"),
  plugins: [react(), tailwindcss()],
  build: { outDir: resolve(repo, "dist"), emptyOutDir: true },
});
