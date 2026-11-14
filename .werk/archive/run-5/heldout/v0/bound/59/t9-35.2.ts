import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createPipelineWriter } from "../src/pipelog/writer.ts";
import { done, git, ok, project } from "./t9-lib.ts";
// Drives the pipeline log writer that a build calls: one build step, one agent session, one check.
const p = project();
const werkDir = join(p.dir, ".werk");
ok(!existsSync(join(werkDir, ".gitignore")) || !/transcripts|checks/.test(readFileSync(join(werkDir, ".gitignore"), "utf8")), "setup: the ignore rules name no detail folder");
const log = join(werkDir, "pipeline.jsonl");
const once = () => {
	const w = createPipelineWriter(log);
	const b = w.start({ run: "run-1", kind: "build" });
	const s = w.start({ run: "run-1", kind: "session" });
	s.end({ result: "green", file: w.writeTranscript(s.id, "full transcript") });
	const c = w.start({ run: "run-1", kind: "check" });
	c.end({ result: "green", exitCode: 0, file: w.writeCheckOutput(c.id, "check output") });
	b.end({ result: "green" });
};
once();
const st = git(p.dir, ["status", "--porcelain", "-uall"]).out;
ok(/pipeline\.jsonl/.test(st), `the pipeline log shows as a new file: ${st}`);
ok(!/transcripts\//.test(st) && !/checks\//.test(st), `the detail files do not show in git status: ${st}`);
const count = (t: string, f: string) => t.split("\n").filter((l) => l.trim() === `${f}/` || l.trim() === `/${f}/`).length;
const ign = () => readFileSync(join(werkDir, ".gitignore"), "utf8");
ok(count(ign(), "transcripts") === 1 && count(ign(), "checks") === 1, `the ignore rules name both folders: ${ign()}`);
once();
ok(count(ign(), "transcripts") === 1 && count(ign(), "checks") === 1, `after a second build each folder is named once: ${ign()}`);
done();
