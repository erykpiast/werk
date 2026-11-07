// Starts the server. See #agents-cli-serve, #v0-map-create and #how-runtime-serve-child.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createMap } from "../../map/create";
import { findMapDir, openStore } from "../../map/store";
import { ListenFailed, startOrReuse } from "../../serve/guard";
import { makeHandler } from "../../serve/handler";
import { LockHeld } from "../../serve/lock";
import { Refused, register } from "../registry";

/** The environment marker that names the parent process; a marked process never starts a child. */
export const PARENT_MARKER = "WERK_SERVE_PARENT";
const DEFAULT_PORT = 4000;
const MAIN_FILE = join(import.meta.dirname, "..", "main.ts");

function parsePort(text: string | undefined): number {
  if (text === undefined) return DEFAULT_PORT;
  const port = Number(text);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Refused(`--port must be a whole number from 0 to 65535, not ${text}`);
  }
  return port;
}

/** Runs this program again under hot reload, passes the stop signals on, and returns its code. */
async function runChild(argv: string[]): Promise<number> {
  const child = Bun.spawn([process.execPath, "--hot", MAIN_FILE, "serve", ...argv], {
    stdio: ["inherit", "inherit", "inherit"],
    env: { ...process.env, [PARENT_MARKER]: String(process.pid) },
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
  return child.exited;
}

register({
  verb: "serve",
  summary: "Serve the map; create one in this folder when none exists at or above it",
  noMap: true,
  flags: [
    { name: "port", kind: "text" },
    { name: "allow", kind: "text" },
    { name: "new" },
    { name: "dev" },
  ],
  async run(call, io) {
    const port = parsePort(call.flags.port);
    const cwd = process.cwd();
    let mapDir = findMapDir(cwd);
    if (mapDir === undefined) {
      mapDir = (await createMap(cwd)).dir;
      io.out(`created a map in ${mapDir}`);
    }

    const parentPid = Number(process.env[PARENT_MARKER]) || undefined;
    const underHot = process.execArgv.includes("--hot");
    if (parentPid === undefined && !underHot && existsSync(MAIN_FILE)) {
      const argv = Object.entries(call.flags).flatMap(([name, value]) =>
        value === "true" ? [`--${name}`] : [`--${name}`, value],
      );
      return runChild(argv);
    }

    const project = basename(dirname(mapDir));
    const store = await openStore(mapDir);
    // Dev mode needs the dev flag and a werk that runs from source. A built werk serves the built client.
    const dev = call.flags.dev === "true" && existsSync(MAIN_FILE);
    try {
      return await startOrReuse({
        mapDir,
        port,
        parentPid,
        dev,
        chat: {
          fresh: call.flags.new === "true",
          ...(call.flags.allow === undefined ? {} : { allow: call.flags.allow }),
        },
        handler: (live) =>
          makeHandler({ project, pid: process.pid, live, read: store.read, store }),
      });
    } catch (error) {
      if (error instanceof LockHeld || error instanceof ListenFailed) {
        throw new Refused(error.message);
      }
      throw error;
    }
  },
});
