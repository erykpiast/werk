import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, gitRepo, spawnWerk, tmp } from "./w-lib.ts";

const base = tmp();
const repo = gitRepo(join(base, "repo"));
const userDir = join(base, "user");
mkdirSync(userDir, { recursive: true });
const file = join(userDir, "projects.json");
const content = '{"this": is [not a list\n';
writeFileSync(file, content);
const p = spawnWerk(repo, ["serve", "--port", "0"], { WERK_USER_DIR: userDir }, 20000);
const out = p.stdout.toString() + p.stderr.toString();
check(!p.killed && p.exitCode !== 0, `start fails (killed ${p.killed}, code ${p.exitCode}): ${out}`);
check(out.includes(file), "error names the list file: " + out);
check(!/serves on/.test(out), "no server ran: " + out);
check(readFileSync(file, "utf8") === content, "list file changed");
