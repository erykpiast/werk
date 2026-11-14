import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build, events, planned } from "./p3-35-lib.ts";
import { check, finish, need } from "./p3-lib.ts";

const MARK = "p3-check-output-marker-7731";
const p = planned(`echo ${MARK}`);
build(p);
const all = events(p) as {
	type: string;
	step: string;
	kind?: string;
	file?: string;
	exitCode?: number;
	wallMs?: number;
}[];
const kindOf = (step: string) =>
	all.find((e) => e.type === "started" && e.step === step)?.kind;
const ended = all.filter((e) => e.type === "ended");
const session = ended.find((e) => kindOf(e.step) === "session");
const chk = ended.find((e) => kindOf(e.step) === "check");
need(session && chk, "a build ran an agent session and a check");
const dir = join(p.dir, ".werk");
check(
	typeof session?.file === "string" &&
		existsSync(join(dir, session.file)) &&
		readFileSync(join(dir, session.file), "utf8").length > 0,
	`the session names a transcript file that holds the transcript: ${session?.file}`,
);
check(
	typeof chk?.file === "string" && existsSync(join(dir, chk.file)),
	`the check names its output file: ${chk?.file}`,
);
check(
	typeof chk?.exitCode === "number" && typeof chk?.wallMs === "number",
	"the check shows its exit code and its time",
);
const keys = Object.keys(chk ?? {}).filter(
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
	keys.length === 0,
	`the ended event of the check keeps nothing else: ${keys.join(",")}`,
);
const text = readFileSync(join(dir, "pipeline.jsonl"), "utf8");
check(!text.includes(MARK), "the full check output is not in the pipeline log");
check(
	chk?.file !== undefined &&
		existsSync(join(dir, chk.file)) &&
		readFileSync(join(dir, chk.file), "utf8").includes(MARK),
	"the full check output is in the named file",
);
finish();
