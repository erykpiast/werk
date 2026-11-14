import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, ticketProject } from "./gk-lib35.ts";
import { check, finish, git } from "./gk-lib.ts";

const p = ticketProject();
const ignore = join(p.dir, ".werk", ".gitignore");
check(!/transcripts|checks/.test(git(p.dir, "check-ignore", "-v", ".werk/transcripts/x.txt")), "the detail folders are not ignored before the first step");
build(p);
const status = git(p.dir, "status", "--porcelain", "-uall");
check(/\.werk\/pipeline\.jsonl/.test(status), `the pipeline log shows as a new file: ${status}`);
check(!/\.werk\/(transcripts|checks)\//.test(status), `the detail files do not show in git status: ${status}`);
const rules = () => readFileSync(ignore, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
const first = rules();
check(first.some((l) => /transcripts/.test(l)) && first.some((l) => /checks/.test(l)), `the ignore rules name both detail folders: ${first}`);
build(p);
const second = rules();
for (const f of ["transcripts", "checks"]) check(second.filter((l) => l.includes(f)).length === 1, `${f} is named one time after a second build: ${second}`);
finish();
