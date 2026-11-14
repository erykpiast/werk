import { build, events, plan, project, target } from "./u-lib35.ts";
import { check, finish, join, existsSync, readFileSync } from "./u-lib.ts";
const p = project();
plan(p);
target(p);
build(p);
const ev = events(p);
const kindOf = (step: string) => ev.find((e) => e.type === "started" && e.step === step)?.kind;
const ended = ev.filter((e) => e.type === "ended");
const session = ended.find((e) => kindOf(e.step) === "session");
const chk = ended.find((e) => kindOf(e.step) === "check");
check(!!session, "an agent session ended");
check(!!chk, "a check ended");
const dir = join(p.dir, ".werk");
if (session) {
	const f = session.file ? join(dir, session.file) : "";
	check(!!session.file && existsSync(f), `the session event names a transcript file that exists: ${session.file}`);
	check(f && existsSync(f) && readFileSync(f, "utf8").length > 0, "the transcript is not empty");
}
if (chk) {
	const f = chk.file ? join(dir, chk.file) : "";
	check(!!chk.file && existsSync(f), `the check event names an output file that exists: ${chk.file}`);
	check(typeof chk.exitCode === "number" && typeof chk.wallMs === "number", "the check event shows the exit code and the time");
	const out = f && existsSync(f) ? readFileSync(f, "utf8") : "";
	check(out.length > 0, "the full check output is in the named file");
	check(!chk.output && !chk.stdout && !chk.text && JSON.stringify(chk).length < 600, `the check event stays small: ${JSON.stringify(chk).length} bytes`);
}
finish();
