// Starts this checkout's core on the project in the current folder, with the client built by u23_vite.config.ts.
// It does what `werk serve` does, and adds the built-client folder, which the command line takes from the checkout's own dist.
import { startCore } from "../core/program/src/core.ts";
import { findMapRoot } from "../core/program/src/mapfolder.ts";
import { portCandidates, wholeNumber } from "../core/program/src/net.ts";

const root = findMapRoot(process.cwd()) as string;
const core = await startCore({
  root,
  ports: portCandidates({
    first: wholeNumber(process.env.WERK_PORT_FIRST),
    last: wholeNumber(process.env.WERK_PORT_LAST),
    start: Math.floor(Math.random() * 1e6),
  }),
  idleExitMs: 600_000,
  chat: {},
  dist: process.env.WERK_U23_DIST,
});
console.log(`werk serving at ${core.url}`);
process.on("SIGTERM", () => void core.stop());
process.on("SIGINT", () => void core.stop());
await core.closed;
process.exit(0);
