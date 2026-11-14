import { check, finish, need, planned, project, repo, seed, tmp } from "./ws-cli.ts";

const p = project();
seed(p, [planned("app/01")]);
const t = p.werk("target");
check(t.code !== 0 && /no target/i.test(t.all), `"werk target" with no path reports no target: code ${t.code} ${t.all}`);
const names = (a: string) => !/unknown verb/i.test(a) && /needs a target|no target/i.test(a) && /werk target|target/i.test(a);
const build = p.werk("build", "app/01");
check(build.code !== 0 && names(build.all), `the build refuses and names the target operation: code ${build.code} ${build.all.split("\n")[0]}`);
const run = p.werk("run", "app");
check(run.code !== 0 && names(run.all), `the run refuses the same way: code ${run.code} ${run.all.split("\n")[0]}`);
const gate = p.werk("gate", "app");
check(gate.code !== 0 && names(gate.all), `the gate refuses the same way: code ${gate.code} ${gate.all.split("\n")[0]}`);
const r = repo(tmp(), "target-repo");
need(p.werk("target", r).code === 0, "werk target <repo> sets the target");
const b2 = p.werk("build", "app/01");
check(b2.code === 0 && !/unknown verb/i.test(b2.all), `the build starts once the target is set: code ${b2.code} ${b2.all.split("\n")[0]}`);
finish();
