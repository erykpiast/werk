import { check, finish, need, ok, project, repo, tmp } from "./bw-lib.ts";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

const p = project();
const log = boardLogPath(join(p.dir, ".werk", "log.jsonl"), p.env);
mkdirSync(join(log, ".."), { recursive: true });
appendFileSync(log, `${JSON.stringify({ type: "planned", id: "v0/01", title: "A ticket", blockers: [], column: "ready" })}\n`);

const none = p.werk("target");
check(none.code !== 0 && /no target/.test(none.err), `werk target reports no target: exit ${none.code}: ${none.err.trim()}`);
const refused = (what: string, args: string[]) => {
	const r = p.werk(...args);
	const known = !/unknown verb/.test(r.err);
	const named = /needs a target|no target/.test(r.err) && /werk target/.test(r.err);
	check(r.code !== 0 && known && named, `${what} refuses, says a target is needed and names the target operation: exit ${r.code}: ${r.err.split("\n")[0]}`);
	return r;
};
const b = refused("the build", ["build", "v0/01"]);
need(!/unknown verb/.test(b.err), "the operation build exists");
const run = refused("the run", ["run", "v0"]);
const gate = refused("the gate", ["gate", "v0"]);
check(run.err === b.err && gate.err === b.err, "the run and the gate give the same refusal as the build");
ok(p, "target", repo(tmp(), "target-repo"));
const started = p.werk("build", "v0/01");
check(started.code === 0, `the build starts once a target is set: exit ${started.code}: ${started.err.split("\n")[0]}`);
finish();
