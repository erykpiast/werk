import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, repo, runToEnd, serveEnv, tmp } from "./lib.ts";

const home = tmp("werk-e154h-");
const folder = repo(tmp("werk-e154-"), "proj");
const file = join(home, "projects.json");
mkdirSync(home, { recursive: true });
const content = "this is { not a valid list ]]\n";
writeFileSync(file, content);
const r = await runToEnd(folder, serveEnv(home), ["serve", "--port", "0"], 30000);
check(!r.timedOut, "the start did not end");
check(r.code !== 0, `the start fails: exit ${r.code}: ${r.out}`);
check(r.out.includes(file) || r.out.includes("projects.json"), `error names the list file: ${r.out}`);
check(!/serves on/.test(r.out), `no server started: ${r.out}`);
check(readFileSync(file, "utf8") === content, "list file changed");
// no server: the machine lock is not held / nothing answers
const lock = join(home, "server.lock");
let held = false;
try { const l = JSON.parse(readFileSync(lock, "utf8")); held = typeof l.pid === "number" && (() => { try { process.kill(l.pid, 0); return true; } catch { return false; } })(); } catch {}
check(!held, "a server holds the machine lock");
finish();
