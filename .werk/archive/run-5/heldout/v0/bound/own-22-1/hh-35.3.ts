import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, events, ticketProject } from "./hh-lib35.ts";
import { check, finish } from "./hh-lib.ts";
const p = ticketProject();
build(p, {});
const ended = events(p).filter((e) => e.type === "ended");
const session = ended.find((e) => typeof e.file === "string" && /transcript/.test(e.file as string));
const chk = ended.find((e) => typeof e.file === "string" && !/transcript/.test(e.file as string));
check(session, "an ended event of an agent session names a transcript file");
check(chk, "an ended event of a check names an output file");
if (session) check(readFileSync(join(p.dir, ".werk", session.file as string), "utf8").length > 0, "the transcript file holds the transcript");
if (chk) {
	check(typeof chk.exitCode === "number" && typeof chk.wallMs === "number", `check event shows exit code and time: ${JSON.stringify(chk)}`);
	check(JSON.stringify(chk).length < 400, "check event stays small");
}
finish();
