// 35.3: an ended event names its detail file; a check keeps only its exit code and time.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { check, finish, readFileSync } from "./hf-lib.ts";
import { build, events, ticketProject } from "./hf-lib35.ts";

const p = await ticketProject();
build(p);
const ev = events(p);
const kindOf = (step: string) => ev.find((e) => e.type === "started" && e.step === step)?.kind;
const ended = ev.filter((e) => e.type === "ended");
const session = ended.find((e) => kindOf(e.step) === "session");
const chk = ended.find((e) => kindOf(e.step) === "check");
check(session?.file && existsSync(join(p.dir, ".werk", session.file)), `the session event names a transcript file that exists: ${JSON.stringify(session)}`);
check(session?.file && readFileSync(join(p.dir, ".werk", session.file), "utf8").length > 0, "the transcript file has the transcript");
check(chk?.file && existsSync(join(p.dir, ".werk", chk.file)), `the check event names its output file: ${JSON.stringify(chk)}`);
check(chk && typeof chk.exitCode === "number" && typeof chk.wallMs === "number", "the check event shows the exit code and the time");
check(chk && !("output" in chk) && JSON.stringify(chk).length < 600, "the check event holds no output");
finish();
