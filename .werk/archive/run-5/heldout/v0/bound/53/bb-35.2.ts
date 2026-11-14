// Bound to the real pipelog writer (src/pipelog/writer.ts): no command starts a build yet, so the test plays one through the writer.
import { check, finish, git, pipe, cost } from "./bb-G-lib.ts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const t = pipe();
const ignorePath = join(t.dir, ".gitignore");
check(!existsSync(ignorePath) && !existsSync(t.logPath), "precondition: no step has ever run");
const run = (n: string) => {
	const build = t.writer.start({ run: n, kind: "build" });
	const session = t.writer.start({ run: n, kind: "session" });
	const tr = t.writer.writeTranscript(session.id, "full transcript\n");
	session.end({ result: "green", cost: cost(1), file: tr });
	const chk = t.writer.start({ run: n, kind: "check", label: "make test" });
	const out = t.writer.writeCheckOutput(chk.id, "check output\n");
	chk.end({ result: "green", exitCode: 0, file: out });
	build.end({ result: "green" });
	return { tr, out };
};
const a = run("run-1");
const status = git(t.p.dir, "status", "--porcelain", "--untracked-files=all");
check(/\?\? \.werk\/pipeline\.jsonl$/m.test(status), `pipeline log shows as a new file: ${status}`);
check(!status.includes("transcripts/") && !status.includes("checks/"), `detail files not in git status: ${status}`);
check(existsSync(join(t.dir, a.tr)) && existsSync(join(t.dir, a.out)), "detail files exist");
const rules = () => readFileSync(ignorePath, "utf8").split("\n").map((l) => l.trim());
check(rules().includes("transcripts/") && rules().includes("checks/"), `ignore rules name both folders: ${rules()}`);
run("run-2");
const count = (r: string) => rules().filter((l) => l === r || l === `/${r}`).length;
check(count("transcripts/") === 1 && count("checks/") === 1, `each folder named once after a second build: ${rules()}`);
finish();
