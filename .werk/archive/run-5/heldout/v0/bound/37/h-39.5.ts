import { check, finish, plannedTicket, project, repo, tmp } from "./bind-lib.ts";
const p = project();
plannedTicket(p, "v0/01");
const none = p.werk("target");
check(none.code !== 0 && /no target/.test(none.err), `werk reports no target: ${none.code} ${none.err}`);
const refusal = (what: string, r: { code: number; out: string; err: string }) =>
	check(r.code !== 0 && !/unknown verb/.test(r.err) && /needs a target|no target/.test(r.err) && /werk target/.test(r.err), `${what} refuses and names the target operation: exit ${r.code}: ${r.err}${r.out}`);
refusal("a build", p.werk("build", "v0/01"));
refusal("a run", p.werk("run", "v0"));
refusal("the gate", p.werk("gate", "v0"));
const r = repo(tmp(), "target-repo");
check(p.werk("target", r).code === 0, "set a target");
const b = p.werk("build", "v0/01");
check(b.code === 0, `the build starts once a target exists: exit ${b.code}: ${b.err}`);
finish();
