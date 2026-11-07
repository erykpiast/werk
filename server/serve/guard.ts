// The guard on the global object: the listening server, its port and its children outlive a hot
// reload, and a reload only swaps in the new request handler. See #how-runtime-swap.
import { devClient, RELOAD } from "./client";
import { type ChatFlags, type Live, startLive } from "./live";
import { isAlive, type Lock, takeLock } from "./lock";

/** The server could not listen on its port. */
export class ListenFailed extends Error {}

type Handler = (req: Request) => Response | Promise<Response>;

type Guard = {
  server: ReturnType<typeof Bun.serve>;
  port: number;
  live: Live;
  children: Set<{ kill: () => void }>;
  /** Resolves with the exit code when the server stops. */
  done: Promise<number>;
};

const KEY = Symbol.for("werk.serve.guard");
const WATCH_MS = 500;

export type StartOptions = {
  mapDir: string;
  /** The port to listen on; 0 picks a free one. */
  port: number;
  /** Builds the request handler; a reload builds it again from the new modules. */
  handler: (live: Live) => Handler;
  /** Dev mode: Vite runs inside this process and serves the client. */
  dev?: boolean;
  /** The serve flags for the chat agent. */
  chat?: ChatFlags;
  /** The process id of the parent to watch, when a parent started this server. */
  parentPid?: number;
};

type Holder = { [KEY]?: Guard };

/** Starts the server, or swaps the handler of the live one. Resolves when the server stops. */
export async function startOrReuse(options: StartOptions): Promise<number> {
  const holder = globalThis as Holder;
  const reuse = holder[KEY];
  if (reuse) {
    reuse.server.reload({ fetch: options.handler(reuse.live) });
    console.log(`werk: reload, reusing the live server on port ${reuse.port}`);
    return reuse.done;
  }

  const lock = await takeLock(options.mapDir);
  const live = startLive(
    options.mapDir,
    options.chat,
    options.dev ? (channel) => devClient(() => channel.send(RELOAD)) : undefined,
  );
  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: options.port,
      // A live channel stays open with no traffic, so the idle timeout must not close it.
      idleTimeout: 0,
      fetch: options.handler(live),
    });
  } catch (error) {
    live.close();
    lock.release();
    throw new ListenFailed(`cannot listen on port ${options.port}: ${(error as Error).message}`);
  }
  const port = server.port as number;
  lock.setPort(port);

  const children = new Set<{ kill: () => void }>();
  let finish: (code: number) => void = () => {};
  const done = new Promise<number>((resolve) => {
    finish = resolve;
  });
  holder[KEY] = { server, port, live, children, done };
  wireStop({ lock, server, live, children, finish, parentPid: options.parentPid });
  console.log(`werk: serving on http://127.0.0.1:${port}`);
  return done;
}

function wireStop(w: {
  lock: Lock;
  server: ReturnType<typeof Bun.serve>;
  live: Live;
  children: Set<{ kill: () => void }>;
  finish: (code: number) => void;
  parentPid: number | undefined;
}): void {
  let watch: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (watch) clearInterval(watch);
    for (const child of w.children) child.kill();
    w.live.close();
    w.lock.release();
    void w.server.stop(true);
    w.finish(0);
  };
  process.on("exit", () => w.lock.release());
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const parent = w.parentPid;
  if (parent !== undefined) {
    watch = setInterval(() => {
      if (!isAlive(parent)) stop();
    }, WATCH_MS);
  }
}
