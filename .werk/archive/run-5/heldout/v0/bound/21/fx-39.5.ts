import { check, finish, gitRepo, proj, tmp } from "./fx-lib.ts";

// A project with a planned ticket and no target.
const p = proj();
p.seedBoard({ type: "planned", id: "t1", title: "Ticket one", blockers: [], column: "ready" });

const t0 = p.werk("target");
check(t0.code !== 0 && /no target/i.test(t0.out), `werk target with no path reports that the project has no target: ${t0.out.trim()}`);

const refusal = (r: { code: number; out: string }, what: string) => {
	check(r.code !== 0, `${what} does not start: exit ${r.code}`);
	check(/needs a target|no target/i.test(r.out) && /werk target/.test(r.out), `${what}: werk says the project needs a target and names the target operation: ${r.out.split("\n")[0]}`);
	return r.out.trim();
};
const b = refusal(p.werk("build", "t1"), "the build");
const r = refusal(p.werk("run", "t1"), "the run");
const g = refusal(p.werk("gate", "t1"), "the gate");
check(b === r && b === g, "the run and the gate give the same refusal as the build");

const target = gitRepo(tmp(), "target");
const set = p.werk("target", target);
check(set.code === 0, `werk target <repository with main>: ${set.out.trim()}`);
const b2 = p.werk("build", "t1");
check(b2.code === 0, `the build starts: ${b2.out.split("\n")[0]}`);
finish();
