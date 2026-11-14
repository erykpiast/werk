import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, repo, runToEnd, serveEnv, tmp } from "./bind-lib.ts";

const base = tmp();
const home = tmp("werk-home-");
const alpha = repo(base, "alpha");
const file = join(home, "projects.json");
const content = "this is { not a valid list\n";
writeFileSync(file, content);
const r = await runToEnd(alpha, serveEnv(home), ["serve", "--port", "0"], 30000);
check(!r.timedOut && r.code !== 0, `the start fails (exit ${r.code}, timed out ${r.timedOut})`);
check(r.out.includes(file) || r.out.includes("projects.json"), `the error names the list file: ${r.out}`);
check(!/serves on/.test(r.out), "no server started");
check(!existsSync(join(home, "server.lock")), "no server lock is left: no server is running");
check(readFileSync(file, "utf8") === content, "the list file is unchanged");
finish();
