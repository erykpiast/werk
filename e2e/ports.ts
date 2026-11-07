// The ports of the browser test servers. Playwright loads the config in its main process first, and
// the workers inherit the environment, so one pick holds for the whole run. Each run picks free
// ports, so two runs on one machine never fight over a port.
import { execFileSync } from "node:child_process";

const NAMES = ["WERK_E2E_PORT", "WERK_E2E_EMPTY_PORT"] as const;

function freePort(): string {
  const code =
    "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})";
  return execFileSync(process.execPath, ["-e", code], { encoding: "utf8" }).trim();
}

function pick(name: (typeof NAMES)[number]): string {
  process.env[name] ??= freePort();
  return process.env[name] as string;
}

/** The port of the server with the fixture project. */
export const mainPort = () => pick("WERK_E2E_PORT");
/** The port of the server on a folder with no map. */
export const emptyPort = () => pick("WERK_E2E_EMPTY_PORT");
