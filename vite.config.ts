// The one Vite config (#how-stack-layout). Every path is absolute, so the server can start Vite from any project folder.
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const repo = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  root: join(repo, 'client'),
  appType: 'custom',
  plugins: [react(), tailwindcss()],
  // The server reloads the page itself on the live channel it already has, so Vite opens no socket of its own (#how-dev-loop).
  server: { hmr: false, ws: false, fs: { allow: [repo] } },
  build: { outDir: join(repo, 'dist', 'client'), emptyOutDir: true },
})
