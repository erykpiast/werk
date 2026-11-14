// build, run and gate verbs do not exist in this checkout: the test fails honestly where they are missing.
import { check, finish, plannedTicket, project, repo, tmp } from "./lib.ts";
const p = project();
plannedTicket(p, "app/01");
const t = p.werk("target");
check(t.code !== 0 && /no target/.test(t.out + t.err), `no target: ${t.out}${t.err}`);
const refusal = (r: { out: string; err: string; code: number }) =>
	r.code !== 0 && /target/.test(r.out + r.err) && /needs? a target|no target/i.test(r.out + r.err) && /werk target/.test(r.out + r.err);
const b = p.werk("ticket", "build", "app/01");
check(refusal(b), `build refusal: ${b.code} ${b.out}${b.err}`);
const r = p.werk("ticket", "run", "plan");
check(refusal(r), `run refusal: ${r.code} ${r.out}${r.err}`);
const g = p.werk("ticket", "gate", "plan");
check(refusal(g), `gate refusal: ${g.code} ${g.out}${g.err}`);
const repoDir = repo(tmp(), "target");
check(p.werk("target", repoDir).code === 0, "target set");
const b2 = p.werk("ticket", "build", "app/01");
check(b2.code === 0, `build starts: ${b2.code} ${b2.out}${b2.err}`);
finish();
