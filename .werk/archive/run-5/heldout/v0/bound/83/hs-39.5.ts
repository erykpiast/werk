import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { check, finish, need, project, repo, tmp } from "./hs-lib.ts";

const p = project();
const log = boardLogPath(p.mapLog, p.env);
mkdirSync(dirname(log), { recursive: true });
appendFileSync(log, `${JSON.stringify({ type: "planned", id: "v0/01", title: "A ticket", blockers: [], column: "ready" })}\n`);

const none = p.werk("target");
check(none.code !== 0 && /no target/.test(none.err), `werk target reports that the project has no target: exit ${none.code}: ${none.err.trim()}`);
const refusals: string[] = [];
const refused = (what: string, args: string[]) => {
	const r = p.werk(...args);
	const known = !/unknown verb/.test(r.err);
	const named = /needs a target|no target/.test(r.err) && /werk target/.test(r.err);
	check(r.code !== 0 && known && named, `${what} does not start and werk says a target is needed and names the target operation (${known ? "known operation" : "this checkout has no such operation"}): exit ${r.code}: ${r.err.split("\n")[0]}`);
	refusals.push(r.err);
};
refused("the build", ["build", "v0/01"]);
refused("the run", ["run", "v0"]);
refused("the gate", ["gate", "v0"]);
check(new Set(refusals).size === 1, "the run and the gate give the same refusal as the build");

const set = p.werk("target", repo(tmp(), "target-repo"));
need(set.code === 0, `werk target takes the path of a git repository that has a main branch: ${set.all}`);
const started = p.werk("build", "v0/01");
check(started.code === 0 && !/unknown verb/.test(started.err), `the build starts once a target is set: exit ${started.code}: ${started.err.split("\n")[0]}`);
finish();
