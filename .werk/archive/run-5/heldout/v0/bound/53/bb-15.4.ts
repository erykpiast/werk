import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, runToEnd, serveEnv, tmp, baseCopy } from "./bb-F-lib.ts";

const dir = baseCopy("alpha");
const home = tmp("bbF-home-");
mkdirSync(home, { recursive: true });
const file = join(home, "projects.json");
const content = "this is [not a valid list\n";
writeFileSync(file, content);
const r = await runToEnd(dir, serveEnv(home), ["serve", "--port", "0"], 20000);
check(!r.timedOut, `start ended by itself (no server running): ${r.out}`);
check(r.code !== 0 && r.code !== null, `start fails: code ${r.code}`);
check(/projects\.json/.test(r.out) && r.out.includes(file), `error names the list file: ${r.out}`);
check(!/serves on/.test(r.out), `no server started: ${r.out}`);
check(readFileSync(file, "utf8") === content, "list file content is the same");
finish();
