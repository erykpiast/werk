import { check, finish, need, repo, tmp } from "./gk-lib.ts";
import { ticketProject } from "./gk-lib35.ts";

const p = ticketProject();
const refusal = (out: string) => !/unknown verb/.test(out) && /(no target|needs a target)/i.test(out) && /werk target/.test(out);
const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.out), `werk target with no path reports no target: ${t.out}`);
const b = p.werk("build", "app/01");
check(b.code !== 0 && refusal(b.out), `the build refuses and names the target operation: code ${b.code} ${b.out.split("\n")[0]}`);
const r = p.werk("run", "app");
check(r.code !== 0 && refusal(r.out), `the run refuses the same way: code ${r.code} ${r.out.split("\n")[0]}`);
const g = p.werk("gate", "app");
check(g.code !== 0 && refusal(g.out), `the gate refuses the same way: code ${g.code} ${g.out.split("\n")[0]}`);
const target = repo(tmp(), "target-repo");
need(p.werk("target", target).code === 0, "werk target <path> sets the target");
const b2 = p.werk("build", "app/01");
check(b2.code === 0 && !/unknown verb/.test(b2.out), `the build starts once the target is set: code ${b2.code} ${b2.out.split("\n")[0]}`);
finish();
