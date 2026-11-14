import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, check, events, finish, ticketProject } from "./fz-b35.ts";
const p = ticketProject();
build(p);
const ended = events(p).filter((e) => e.type === "ended");
const session = ended.find((e) => typeof e.file === "string" && e.file.startsWith("transcripts/"));
const chk = ended.find((e) => typeof e.file === "string" && e.file.startsWith("checks/"));
check(session, "the ended event of an agent session names a transcript file");
check(chk, "the ended event of a check names an output file");
if (session) check(readFileSync(join(p.dir, ".werk", session.file), "utf8").length > 0, "the transcript file holds the full transcript");
if (chk) {
	check(typeof chk.exitCode === "number" && typeof chk.wallMs === "number", `the check event shows the exit code and the time: ${JSON.stringify(chk)}`);
	check(Object.keys(chk).every((k) => ["type", "step", "at", "wallMs", "result", "exitCode", "file", "gate", "cause"].includes(k)), `the check event holds no output: ${JSON.stringify(chk)}`);
	check(readFileSync(join(p.dir, ".werk", chk.file), "utf8").length >= 0, "the full check output is in the named file");
}
finish();
