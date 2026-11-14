import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, git } from "./t1-lib.ts";
import { built } from "./t1-lib35.ts";

const p = built();
const status = git(p.dir, "status", "--porcelain", "--untracked-files=all");
check(/pipeline\.jsonl/.test(status), `the pipeline log shows as a new file git can track: ${status}`);
check(!/transcripts\/|checks\//.test(status), `the detail files do not show in git status: ${status}`);
const ignore = () => (existsSync(join(p.dir, ".gitignore")) ? readFileSync(join(p.dir, ".gitignore"), "utf8") : "") + (existsSync(join(p.dir, ".werk", ".gitignore")) ? readFileSync(join(p.dir, ".werk", ".gitignore"), "utf8") : "");
check(/transcripts\//.test(ignore()) && /checks\//.test(ignore()), "the ignore rules name both detail folders");
const second = p.werk("build", "app/01");
check(second.code === 0, `a second build starts: ${second.all.slice(0, 200)}`);
const rules = ignore().split("\n").map((l) => l.trim());
check(rules.filter((l) => l.replace(/^\//, "") === "transcripts/").length === 1 && rules.filter((l) => l.replace(/^\//, "") === "checks/").length === 1, "each detail folder is named once");
void writeFileSync;
finish();
