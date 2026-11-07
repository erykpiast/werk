// The project lock beside the map's log. See #proj-locks.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const LOCK_FILE = "serve.lock";
/** How long a start waits for a live holder, which covers a server that is still stopping. */
export const WAIT_MS = 3000;
const POLL_MS = 100;

/** Another live server holds the project. */
export class LockHeld extends Error {
  constructor(
    readonly pid: number | undefined,
    readonly port: number | undefined,
  ) {
    super(
      `another werk server runs on this project: port ${port ?? "unknown"}, process ${pid ?? "unknown"}`,
    );
  }
}

export type Holder = { pid: number; port?: number };

export type LockOptions = {
  waitMs?: number;
  alive?: (pid: number) => boolean;
};

export type Lock = {
  /** Records the port the server listens on. */
  setPort: (port: number) => void;
  /** Removes the lock when this holder still owns it. */
  release: () => void;
};

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The holder a lock file names, or undefined when it does not parse. */
export function parseHolder(text: string): Holder | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return undefined;
    const { pid, port } = value as Record<string, unknown>;
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return undefined;
    return typeof port === "number" ? { pid, port } : { pid };
  } catch {
    return undefined;
  }
}

/** Takes the lock in the map folder, or throws LockHeld after the wait. */
export async function takeLock(dir: string, options: LockOptions = {}): Promise<Lock> {
  const path = join(dir, LOCK_FILE);
  const alive = options.alive ?? isAlive;
  const deadline = Date.now() + (options.waitMs ?? WAIT_MS);
  const write = (holder: Holder) => writeFileSync(path, JSON.stringify(holder));

  for (;;) {
    try {
      writeFileSync(path, JSON.stringify({ pid: process.pid }), { flag: "wx" });
      return {
        setPort: (port) => write({ pid: process.pid, port }),
        release() {
          if (existsSync(path) && parseHolder(readFileSync(path, "utf8"))?.pid === process.pid) {
            rmSync(path, { force: true });
          }
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue; // the holder removed it between our create and our read
    }
    const holder = parseHolder(text);
    const waiting = Date.now() < deadline;
    if (holder !== undefined && !alive(holder.pid)) rmSync(path, { force: true });
    else if (holder === undefined && !waiting) rmSync(path, { force: true });
    else if (holder !== undefined && !waiting) throw new LockHeld(holder.pid, holder.port);
    else await Bun.sleep(POLL_MS);
  }
}
