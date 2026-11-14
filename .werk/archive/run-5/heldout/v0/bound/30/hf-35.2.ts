// 35.2: the first write hides the detail folders from git, once.
import { join } from "node:path";
import { check, finish, git, readFileSync } from "./hf-lib.ts";
import { build, ticketProject } from "./hf-lib35.ts";

const p = await ticketProject();
build(p);
const status = git(p.dir, "status", "--porcelain", "-uall");
check(/pipeline\.jsonl/.test(status), `the pipeline log shows as a new file: ${status}`);
check(!/transcripts\/|checks\//.test(status), `the detail files do not show in git status: ${status}`);
const rules = () =>
	readFileSync(join(p.dir, ".werk", ".gitignore"), "utf8")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
const first = rules();
check(first.some((l) => /transcripts/.test(l)) && first.some((l) => /checks/.test(l)), `the ignore rules name both folders: ${first}`);
build(p);
const second = rules();
check(second.filter((l) => /transcripts/.test(l)).length === 1 && second.filter((l) => /checks/.test(l)).length === 1, `each folder is named once after a second build: ${second}`);
finish();
