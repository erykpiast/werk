import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./fx-lib.ts";
import { build, events, withTicket } from "./fx-lib35.ts";

const { p } = withTicket();
build(p);
const ev = events(p);
const kindOf = (step: string) => ev.find((e) => e.type === "started" && e.step === step)?.kind;
const ended = ev.filter((e) => e.type === "ended");
const session = ended.find((e) => kindOf(e.step) === "session");
const chk = ended.find((e) => kindOf(e.step) === "check");
check(!!session, "an ended event of an agent session exists");
check(!!chk, "an ended event of a check exists");
if (session) {
	check(typeof session.file === "string" && session.file.startsWith("transcripts/"), `the session event names the transcript file: ${session.file}`);
	check(!!session.file && existsSync(join(p.dir, ".werk", session.file)) && readFileSync(join(p.dir, ".werk", session.file), "utf8").length > 0, "the transcript file holds the full transcript");
}
if (chk) {
	check(typeof chk.file === "string" && chk.file.startsWith("checks/"), `the check event names the check output file: ${chk.file}`);
	check(typeof chk.exitCode === "number" && typeof chk.wallMs === "number", "the check event shows the exit code and the time");
	const extra = Object.keys(chk).filter((k) => !["type", "step", "at", "wallMs", "result", "exitCode", "file", "gate", "cause"].includes(k));
	check(extra.length === 0, `the check event holds nothing else: ${extra}`);
	check(!!chk.file && existsSync(join(p.dir, ".werk", chk.file)), "the full check output is in the named file");
	const log = existsSync(join(p.dir, ".werk", "pipeline.jsonl")) ? readFileSync(join(p.dir, ".werk", "pipeline.jsonl"), "utf8") : "";
	check(!/stdout|stderr/.test(log), "the pipeline log holds no check output");
}
finish();
