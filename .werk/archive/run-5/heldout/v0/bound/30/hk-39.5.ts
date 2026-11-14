import { check, finish, need, planned, repo, tmp, TICKET } from "./hk-lib-a.ts";

const p = planned({ target: false });
const none = p.werk("target");
check(none.code !== 0 && /no target/i.test(none.all), `werk target with no path reports no target: exit ${none.code}: ${none.all.trim()}`);
const refusal = (what: string, args: string[]) => {
	const r = p.werk(...args);
	need(!/Usage: werk|unknown verb/i.test(r.all), `werk has no ${what} operation: ${r.all.split("\n")[0]}`);
	check(r.code !== 0 && /target/i.test(r.err) && /werk target/.test(r.err), `${what} refuses and names the target operation: exit ${r.code}: ${r.err.split("\n")[0]}`);
	return r;
};
const b = refusal("build", ["build", TICKET]);
const run = refusal("run", ["run", "v0"]);
const gate = refusal("gate", ["gate", "v0"]);
check(run.err === b.err && gate.err === b.err, "run and gate give the same refusal as the build");
const t = p.werk("target", repo(tmp(), "target-repo"));
check(t.code === 0, `werk target with a git repository that has a main branch: ${t.all}`);
const started = p.werk("build", TICKET);
check(started.code === 0, `the build starts once a target is set: exit ${started.code}: ${started.all.split("\n")[0]}`);
finish();
