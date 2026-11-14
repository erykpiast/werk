import { build, check, events, finish, git, planned, status } from "./hk-lib-a.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const p = planned({ ignore: "node_modules/\n" });
const ignoreText = () => readFileSync(join(p.dir, ".gitignore"), "utf8");
build(p);
const st = status(p);
const files = events(p).map((e) => String(e.file ?? "")).filter(Boolean);
check(/pipeline\.jsonl/.test(st) && /^\?\?.*pipeline\.jsonl/m.test(st), `pipeline log shows as a new untracked file: ${st}`);
check(files.length > 0, "an ended event names a detail file");
for (const f of files) check(!st.includes(f.split("/").pop() as string), `detail file ${f} is not in git status: ${st}`);
const dirs = [...new Set(files.map((f) => f.split("/")[0]))];
check(dirs.length >= 2, `two detail folders exist: ${dirs}`);
for (const d of dirs) check(ignoreText().includes(d as string), `ignore rules name ${d}: ${ignoreText()}`);
void git;
build(p);
for (const d of dirs) check(ignoreText().split("\n").filter((l) => l.includes(d as string)).length === 1, `ignore rules name ${d} one time: ${ignoreText()}`);
finish();
