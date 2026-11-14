import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, finish, git } from "./hs-lib.ts";
import { build, ticketProject } from "./hs-lib35.ts";

const p = ticketProject();
const dir = dirname(p.mapLog);
build(p);
const status = git(p.dir, "status", "--porcelain", "--untracked-files=all");
check(/pipeline\.jsonl/.test(status), `the pipeline log shows as a new file that git can track:\n${status}`);
check(!/transcripts\//.test(status) && !/checks\//.test(status), `the transcript file and the check output file do not show in git status:\n${status}`);
const rules = (() => {
	try {
		return readFileSync(join(dir, ".gitignore"), "utf8");
	} catch {
		return "";
	}
})();
const count = (name: string) => rules.split("\n").filter((l) => l.replace(/^\//, "").replace(/\/$/, "") === name).length;
check(count("transcripts") === 1 && count("checks") === 1, `the ignore rules name both detail folders:\n${rules}`);
build(p);
const again = readFileSync(join(dir, ".gitignore"), "utf8");
check(again === rules, `after a second build the ignore rules still name each folder once:\n${again}`);
finish();
