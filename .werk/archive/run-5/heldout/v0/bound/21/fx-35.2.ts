import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { check, cleanEnv, finish } from "./fx-lib.ts";
import { build, withTicket } from "./fx-lib35.ts";

const { p } = withTicket();
const git = (...a: string[]) => spawnSync("git", a, { cwd: p.dir, env: cleanEnv(), encoding: "utf8" }).stdout;
// No step has ever run, and the ignore rules do not name the two detail folders.
const ignoreFile = join(p.dir, ".werk", ".gitignore");
check(!existsSync(join(p.dir, ".werk", "pipeline.jsonl")), "no step has run yet");
check(!existsSync(ignoreFile) || !/transcripts|checks/.test(readFileSync(ignoreFile, "utf8")), "the ignore rules do not name the detail folders yet");
build(p);
const status = git("status", "--porcelain", "-uall");
check(/\?\? .*pipeline\.jsonl/.test(status), `the pipeline log shows as a new file: ${status}`);
check(!/transcripts\//.test(status) && !/checks\//.test(status), `the transcript and check output files do not show: ${status}`);
check(existsSync(join(p.dir, ".werk", "transcripts")) || existsSync(join(p.dir, ".werk", "checks")), "a detail file was written");
const rules = existsSync(ignoreFile) ? readFileSync(ignoreFile, "utf8").split("\n").map((l) => l.trim()) : [];
check(rules.includes("transcripts/") && rules.includes("checks/"), `the ignore rules name both detail folders: ${JSON.stringify(rules)}`);
build(p);
const again = existsSync(ignoreFile) ? readFileSync(ignoreFile, "utf8").split("\n").map((l) => l.trim()) : [];
check(again.filter((r) => r === "transcripts/").length === 1 && again.filter((r) => r === "checks/").length === 1, `each detail folder is named one time: ${JSON.stringify(again)}`);
finish();
