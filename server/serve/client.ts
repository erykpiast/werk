// How the server hands out the client. See #how-dev-loop, #how-stack-react and #how-stack-layout.
// In dev the server starts Vite in middleware mode inside its own process and hands it each
// client request. Outside dev it serves the built client.
import { createServer } from "node:net";
import { join, normalize, resolve } from "node:path";
import { runMiddleware } from "./node-bridge";

export type Client = {
  /** The page HTML with the client's scripts, or undefined when no client is available. */
  page: () => Promise<string | undefined>;
  /** The response for a client file, or undefined when the client has no such file. */
  asset: (req: Request) => Promise<Response | undefined>;
  close: () => void;
};

const REPO = join(import.meta.dirname, "..", "..");
const CLIENT_DIR = join(REPO, "client");
const DIST_DIR = join(REPO, "dist");

/** The event kind that tells a page to load itself again. */
export const RELOAD = "reload";

/** Serves the built client from the output folder. */
export function builtClient(dist: string = DIST_DIR): Client {
  const root = resolve(dist);
  return {
    async page() {
      const file = Bun.file(join(root, "index.html"));
      return (await file.exists()) ? file.text() : undefined;
    },
    async asset(req) {
      const { pathname } = new URL(req.url);
      const path = normalize(join(root, decodeURIComponent(pathname)));
      if (!path.startsWith(`${root}/`) || path === join(root, "index.html")) return undefined;
      const file = Bun.file(path);
      return (await file.exists()) ? new Response(file) : undefined;
    },
    close() {},
  };
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address() as { port: number };
  await new Promise<void>((done) => probe.close(() => done()));
  return port;
}

/**
 * Starts Vite on the first request. A client edit that Vite cannot apply reaches `onReload`
 * instead of Vite's own socket, so the page reloads from the live channel it already holds.
 */
export function devClient(onReload: () => void): Client {
  const started = (async () => {
    const { createServer: createVite } = await import("vite");
    const vite = await createVite({
      configFile: join(REPO, "vite.config.ts"),
      appType: "custom",
      server: { middlewareMode: true, hmr: { port: await freePort(), host: "127.0.0.1" } },
      plugins: [
        {
          name: "werk-reload-signal",
          configureServer(server) {
            const hot = server.environments.client.hot;
            const send = hot.send.bind(hot) as (...args: unknown[]) => void;
            hot.send = ((...args: unknown[]) => {
              const payload = args[0] as { type?: string } | undefined;
              if (payload?.type === "full-reload") onReload();
              else send(...args);
            }) as typeof hot.send;
          },
        },
      ],
    });
    return vite;
  })();
  return {
    async page() {
      const vite = await started;
      const html = await Bun.file(join(CLIENT_DIR, "index.html")).text();
      return vite.transformIndexHtml("/", html);
    },
    async asset(req) {
      const vite = await started;
      return runMiddleware(vite.middlewares as never, req);
    },
    close() {
      void started.then((vite) => vite.close());
    },
  };
}
