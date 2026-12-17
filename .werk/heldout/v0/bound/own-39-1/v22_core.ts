// Serves the map of a folder with the checkout's own core and a client build that the caller made. An optional port is the only one tried.
import { startCore } from "../core/program/src/core.ts";
import { portCandidates, wholeNumber } from "../core/program/src/net.ts";

const [root, dist, port] = process.argv.slice(2) as [string, string, string | undefined];
const core = await startCore({
  root,
  dist,
  idleExitMs: 600000,
  ports: port
    ? [Number(port)]
    : portCandidates({
        first: wholeNumber(process.env.WERK_PORT_FIRST),
        last: wholeNumber(process.env.WERK_PORT_LAST),
        start: Math.floor(Math.random() * 1e6),
      }),
});
console.log(`werk serving ${root} at ${core.url}`);
process.on("SIGTERM", () => void core.stop());
process.on("SIGINT", () => void core.stop());
await core.closed;
process.exit(0);
