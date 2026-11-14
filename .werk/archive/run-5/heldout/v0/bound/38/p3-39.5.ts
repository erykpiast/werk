import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { check, copyBase, finish, need, repo, tmp, werkIn } from "./p3-lib.ts";

const { dir, home } = copyBase();
const env = { WERK_USER_DIR: home };
const werk = (...args: string[]) => werkIn(dir, env, ...args);
const log = boardLogPath(join(dir, ".werk", "log.jsonl"), env);
mkdirSync(join(log, ".."), { recursive: true });
appendFileSync(
	log,
	`${JSON.stringify({ type: "planned", id: "v0/01", title: "A ticket", blockers: [], column: "ready" })}\n`,
);

const none = werk("target");
check(
	none.code !== 0 && /no target/i.test(none.err + none.out),
	`werk target with no path reports no target: exit ${none.code}: ${(none.err + none.out).trim()}`,
);
const refused = (what: string, args: string[]) => {
	const r = werk(...args);
	const known = !/unknown verb/.test(r.err);
	const named =
		/needs a target|no target/i.test(r.err) && /werk target|target/.test(r.err);
	check(
		r.code !== 0 && known && named,
		`${what} refuses without a target and names the target operation: exit ${r.code}: ${r.err.split("\n")[0]}`,
	);
	return r;
};
const b = refused("the build", ["build", "v0/01"]);
need(!/unknown verb/.test(b.err), "the operation build exists");
const run = refused("the run", ["run", "v0"]);
const gate = refused("the gate", ["gate", "v0"]);
check(
	run.err === b.err && gate.err === b.err,
	"the run and the gate give the same refusal as the build",
);
const t = werk("target", repo(tmp(), "target-repo"));
check(
	t.code === 0,
	`werk target with a git repository that has a main branch works: exit ${t.code}: ${t.err}`,
);
const started = werk("build", "v0/01");
check(
	started.code === 0,
	`the build starts once a target is set: exit ${started.code}: ${started.err.split("\n")[0]}`,
);
finish();
