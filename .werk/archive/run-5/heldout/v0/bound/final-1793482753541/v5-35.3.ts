// 35.3: an ended event names the detail file and keeps a check small.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	build,
	check,
	events,
	finish,
	pipelinePath,
	ticketProject,
} from "./v5-pipe.ts";

const MARK = "CHECK-OUTPUT-MARKER-7421";
const p = ticketProject([`echo ${MARK}`]);
build(p);
const ev = events(p);
const kindOf = (step: string) =>
	ev.find((e) => e.type === "started" && e.step === step)?.kind;
const ended = ev.filter((e) => e.type === "ended");
const session = ended.find((e) => kindOf(e.step) === "session");
const chk = ended.find((e) => kindOf(e.step) === "check");
const folder = dirname(p.mapLog);
check(session, "an agent session ended");
check(chk, "a check ended");
if (session) {
	const file = session.file;
	check(
		typeof file === "string" && file !== "",
		"the ended event of the agent session names the transcript file",
	);
	if (typeof file === "string") {
		const path = join(folder, file);
		check(
			existsSync(path) && readFileSync(path, "utf8").length > 0,
			`the transcript file ${file} holds the full transcript`,
		);
	}
}
if (chk) {
	const file = chk.file;
	check(
		typeof file === "string" && file !== "",
		"the ended event of the check names the check output file",
	);
	check(
		typeof chk.exitCode === "number" && typeof chk.wallMs === "number",
		`the event shows the exit code and the time: ${JSON.stringify(chk)}`,
	);
	const extra = Object.keys(chk).filter(
		(k) =>
			![
				"type",
				"step",
				"at",
				"wallMs",
				"result",
				"exitCode",
				"file",
				"gate",
				"cause",
			].includes(k),
	);
	check(
		extra.length === 0,
		`the check event shows only the exit code and the time, not ${extra}`,
	);
	check(
		!JSON.stringify(chk).includes(MARK),
		"the full check output is not in the event",
	);
	if (typeof file === "string") {
		const path = join(folder, file);
		check(
			existsSync(path) && readFileSync(path, "utf8").includes(MARK),
			"the full check output is in the named file",
		);
	}
}
check(
	!readFileSync(pipelinePath(p), "utf8").includes(MARK),
	"the full check output is not in the pipeline log",
);
finish();
