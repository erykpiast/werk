import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, events, ticketProject } from "./gk-lib35.ts";
import { check, finish } from "./gk-lib.ts";

const p = ticketProject();
build(p);
const ended = events(p).filter((e) => e.type === "ended");
const session = ended.find((e) => typeof e.file === "string" && e.file.startsWith("transcripts/"));
const chk = ended.find((e) => typeof e.file === "string" && e.file.startsWith("checks/"));
check(session, "the ended event of an agent session names a transcript file");
check(chk, "the ended event of a check names a check output file");
if (session) check(readFileSync(join(p.dir, ".werk", session.file), "utf8").length > 0, "the transcript file holds the transcript");
if (chk) {
	check(typeof chk.exitCode === "number" && typeof chk.wallMs === "number", `the check event shows the exit code and the time: ${JSON.stringify(chk)}`);
	check(!("output" in chk) && JSON.stringify(chk).length < 400, "the check event stays small");
	check(readFileSync(join(p.dir, ".werk", chk.file), "utf8").length > 0, "the full check output is in the named file");
}
finish();
