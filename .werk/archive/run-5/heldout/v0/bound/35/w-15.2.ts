import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "./w-lib.ts";
import { folder, machine, projectList, startServer } from "./w-lib15.ts";
const mine = machine();
const theirs = machine();
const alpha = folder("alpha");
const gamma = folder("gamma");
// A different live werk server (its own per-user folder) holds the project lock of gamma.
const other = await startServer(gamma, theirs);
const holderInfo = JSON.parse(await Bun.file(join(gamma, ".werk/server.lock")).text()) as { pid: number };
check(holderInfo.pid === other.proc.pid, "the other server holds gamma's lock");
// gamma is on my project list.
writeFileSync(join(mine.user, "projects.json"), JSON.stringify([gamma]));
const s = await startServer(alpha, mine);
const list = await projectList(s.url);
const a = list.find((p) => p.name === "alpha");
const g = list.find((p) => p.name === "gamma");
check(a?.status === "open", "alpha open: " + JSON.stringify(list));
check(g?.status === "locked", "gamma locked: " + JSON.stringify(list));
const r = await fetch(`${s.url}/p/gamma/`);
const body = await r.text();
check(r.status >= 400, "gamma does not open, got status " + r.status);
check(body.includes(String(other.port)) && body.includes(String(other.proc.pid)), `the answer names port ${other.port} and process id ${other.proc.pid}: ${body}`);
other.stop();
s.stop();
